# Alethevis

**Spatial instruments for land surveyors, computed in the browser.**
Live at **[alethevis.org](https://alethevis.org)**.

Alethevis is the hub and master landing page for a decoupled ecosystem of single-purpose
spatial applications. It hosts three client-side surveying instruments and links the
platform's micro-apps, which keep their own subdomains and release cadence:

| Application | Host | Status |
| --- | --- | --- |
| **Alethevis Core** (this repo) — terrain profile, polygon area, land units | `alethevis.org` | live |
| **TerraFact** — land suitability and environmental intelligence, part of the LandIQ ecosystem | `terrafact.alethevis.org` | beta |
| **MethodFlow** — research-methodology diagrams → LaTeX/TikZ, Word, Mermaid | `methodflow.alethevis.org` | live |

---

## Domains and redirects

- **Canonical host:** `https://alethevis.org` (apex). Every page's canonical link, Open Graph
  URL, sitemap entry and JSON-LD `url` is built from it, so a host change is a one-line change
  in `src/seo/site.ts` plus `astro.config.mjs`.
- **`www.alethevis.org`** is 301-redirected to the apex by `vercel.json` (`redirects` block),
  so both hostnames resolve to one canonical URL.
- **Product subdomains:** `terrafact.alethevis.org` and `methodflow.alethevis.org` are separate
  Vercel projects/DNS records; this repository only links to them.
- **Legacy domains** are not referenced by this codebase. They are retired with permanent 301s
  at the Cloudflare edge (host → `alethevis.org`, path and query preserved), so old bookmarks
  and indexed URLs land on the equivalent page here.

The only remaining legacy name in the source is the deployed Cloudflare Worker hostname that
serves tiles and elevation samples. It is infrastructure, not copy: renaming the worker is a
single constant in `src/ui/tools/basemap.ts` (then the CSP in `vercel.json`, the
service-worker tile allow-list and the QA allow-list).

---

## What is in this repository

A **static, pre-rendered** Astro site with three React islands. There is no backend, no
database, no account system and no server-side computation: every result is produced in
the browser tab from the numbers you enter.

### Instruments

1. **Terrain Profile** — *default view.* Elevation cross-sections from two map clicks, a
   drawn route, or an uploaded `CSV / TXT / XLSX` sheet. Returns distance, climb, descent,
   net change, min/max/mean elevation, per-station gradient, maximum gradient with the
   station it occurs at, and a slope classification — plus an interactive SVG profile,
   a station table and CSV/JSON/PDF export.
2. **Polygon Area & Coordinate Engine** — accepts the three coordinate systems a surveyor
   actually receives: local Cartesian `X, Y` (metres), **UTM eastings/northings** (zone 1–60,
   hemisphere-aware), and WGS 84 `lon, lat` in decimal or DMS (auto-projected to its UTM zone
   for grid work). Returns the **grid** surface (Gaussian shoelace on projected metres), the
   **geodesic** surface (Karney ellipsoidal area), and the **ground** surface (grid ÷ CSF²,
   using a combined scale factor estimated from the parcel's distance to the central meridian
   and mean elevation, or a surveyed override) — plus closure, centroid, per-leg grid/geodesic/
   ground distances and bearings, self-intersection detection and the full unit breakdown.
   Projected data is plotted on a white coordinate sheet; geographic data is digitised on the map.
3. **Land Area Unit Converter** — one value in, every unit out: metric, imperial and the
   Kenyan cadastral/agricultural set (gunta, rood, decimal), with exact factors and a
   width × length dimension helper.

### Export pipeline

Every tool exports three artefacts, all generated client-side:

- **CSV** — UTF-8 BOM, RFC 4180 quoting, self-describing column headers with units.
- **JSON** — verification envelope under the `alethevis.report/v1` schema, carrying the
  method statement, parameters and an ISO-8601 UTC timestamp.
- **PDF** — an A4 field report typeset with [`pdf-lib`](https://pdf-lib.js.org/), with the
  Alethevis mark drawn as vector primitives, hairline rules, paginated tables and
  `Page n of m` footers.

---

## Architecture

```
src/
├─ math/        pure TypeScript geodesy — WGS 84, UTM (Krüger order-6 transverse Mercator,
│               dependency-free), Gaussian shoelace, combined scale factor, terrain
│               statistics, unit tables, RFC 4180 / XLSX ingestion. No DOM, no network.
├─ ui/
│   ├─ styles/  tokens.css (design system) · base.css · components.css · tools.css
│   ├─ components/  Astro shell (header, footer, mark, hero figure) + React primitives
│   ├─ tools/   React islands: Workspace, TerrainTool, PolygonTool, ConverterTool,
│   │           MapCanvas, PlotSurface, ProfileChart · basemap.ts (tile + elevation sources)
│   └─ hub/     HubFilter — the ecosystem app directory
├─ exports/     CSV / JSON / PDF (pdf-lib) generators
├─ seo/         site.ts (metadata source of truth), schema.ts (JSON-LD), content/*
├─ layouts/     BaseLayout (head, fonts, JSON-LD), ToolPage (data-driven SEO template)
└─ pages/       index, terrain-profile, polygon-area, land-unit-converter, about, 404
public/         brand SVGs + raster icons, Open Graph card, robots.txt, manifest, sw.js
scripts/        brand asset generator, static output QA harness
LICENSE         proprietary licence
THIRD-PARTY-NOTICES.md  bundled licences and data attributions
```

**Stack:** Astro 7 (static output) · React 19 islands · TypeScript strict · Leaflet (lazy) ·
dependency-free UTM (Krüger series) · GeographicLib geodesics · pdf-lib · SheetJS ·
self-hosted IBM Plex.

### Basemap and tile caching

The map opens on **satellite imagery** (Esri World Imagery, native zoom 19, upscaled to 21), so
field boundaries and plots are legible from zoom 16. A switcher offers **Terrain** and
**Streets** as well. The terrain layer starts at the **Alethevis edge tile service** (a Cloudflare
Worker proxying a Thunderforest topo style over OpenStreetMap data, `Cache-Control: immutable`,
CORS `*`); that worker, not a third-party free tier, absorbs the traffic because tiles are cached
at Cloudflare's edge for a year. Each layer has its own ordered fallback chain (Esri World
Topographic, OpenTopoMap, CARTO Voyager, OpenStreetMap).

On top of that, `public/sw.js` installs a bounded service-worker cache
(`alethevis-tiles-v7`, 1500 tiles; `alethevis-assets-v7`, 120 assets) with cache-first
semantics for tiles and hashed build assets, and network-first for HTML navigations so a deploy
is picked up immediately. A returning visitor answers map requests from their own disk before
the network is touched. Elevation sampling uses the edge service and Open-Meteo (the ~90 m
Copernicus grid), batched at 100 coordinates per request and memoised per session. When that
grid reports a line as perfectly flat, the browser also samples the finer terrarium DEM
(Mapzen/AWS terrain tiles, ~30 m) so a valley floor and a genuinely level line are reported
differently — and if both grids agree the line is flat, the instrument says so.

### Why static pre-rendering

Search crawlers receive finished HTML — headings, engineering prose, formula documentation,
feature breakdowns and JSON-LD — without executing JavaScript. The instruments hydrate
afterwards. Every route ships one inlined stylesheet, three preloaded WOFF2 faces, zero
third-party scripts and no render-blocking external requests.

### SEO layer

- Semantic `<h1>`/`<h2>` structure with one `<h1>` per page and descriptive copy in the
  initial payload.
- `SoftwareApplication` + `WebApplication` JSON-LD per instrument, `Organization`,
  `WebSite`, `ItemList`, `BreadcrumbList`, `TechArticle` and `FAQPage` nodes in a single
  `@graph`.
- Per-page canonical URLs, unique keyword-led titles and descriptions, Open Graph +
  Twitter card with a generated 1200×630 preview.
- `sitemap.xml` generated at build time from the same route table the navigation uses
  (`src/pages/sitemap.xml.ts`), a hand-written `robots.txt` referencing it,
  `site.webmanifest`, and favicons derived from the channel mark.

---

## Brand

The identity is built for spatial engineers, not for a SaaS pitch deck.

| Token | Value | Role |
| --- | --- | --- |
| Ink | `#0E1413` | Basalt black with a green-grey cast — text, mark tile |
| Paper | `#F6F3EC` | Warm survey stock — page ground |
| Signal | `#C0451E` | Vermilion, the only loud colour — actions, station dot |
| Verdigris | `#2E6F68` | Oxidised copper — data series, links |
| Ochre | `#B47B1A` | Contour/elevation accent |

Type: **IBM Plex Sans** (UI) and **IBM Plex Mono** (every figure, coordinate and label),
self-hosted WOFF2, latin subset.

**The channel mark** (`public/brand/alethevis-mark.svg`) is the cartographic symbol for a
triangulation station — a triangle with a station dot — set on a basalt tile over a hairline
graticule. It is drawn on a 48-unit grid, uses two colours, and stays legible at 16 px.
It appears inline in the header, in the footer, as the favicon, in the app manifest and in
the generated Open Graph card.

---

## Local development

```bash
npm install
npm run dev            # http://localhost:4321
npm run build          # static site → dist/
npm run preview        # serve the built output
npm test               # vitest — 9 suites: geodesy, UTM/Krüger, polygon surfaces, terrain,
                       #   units, parsers, exports (PDF/CSV/JSON) and the basemap chain
npm run qa:accuracy    # independent UTM/area/CSF accuracy verification (45 assertions)
npm run qa             # static SEO / link / CSP / service-worker / bundle audit of dist/
npm run verify         # all of the above in order: tests → accuracy → build → audit
npm run brand          # regenerate icons + Open Graph card (needs sharp)
```

Node **≥ 22.23.4** is required (Astro 7 and Vite). A `.nvmrc` is included, and
`package.json` declares the engine so Vercel selects a supported runtime.

---

## Deploy: GitHub → Vercel

```bash
# 1. from this directory, initialise the repository
git init -b main
git add -A
git commit -m "feat: Alethevis — client-side surveying instruments, ecosystem hub and SEO layer"

# 2. create the GitHub repository, then wire the remote
#    (repo name: alethevis — the flagship hub for alethevis.org)
git remote add origin https://github.com/<your-github-username>/alethevis.git
git push -u origin main
```

Then on Vercel:

1. **Add New → Project → Import** the `alethevis` repository.
2. Framework preset is detected as **Astro**; build command `npm run build`, output
   directory `dist`. Leave the rest at defaults — `vercel.json` already sets `cleanUrls`,
   `trailingSlash: false`, immutable asset caching and the security headers.
3. **Settings → Domains** → add `alethevis.org` and `www.alethevis.org`; set the apex as
   the primary redirect target and point DNS at Vercel (`A 76.76.21.21` for the apex, or the
   `CNAME` Vercel shows for `www`).
4. Point the ecosystem subdomains (`landiq.`, `methodflow.`) at their own Vercel projects —
   they are separate deployments, deliberately decoupled from this one.

No environment variables are required. The build is fully static and reproducible from a
clean clone.

---

## Accuracy, limits and honesty

Geodesic calculations use WGS 84 with `a = 6 378 137 m` and `1/f = 298.257223563`.
Planar calculations treat `X, Y` as a grid in metres with no implied projection. Map-mode
elevations are sampled from a global bare-earth elevation surface and are *not* survey
accuracy; for design work, upload your own reduced levels. Alethevis is a planning,
verification and coursework instrument — it is not a substitute for a licensed surveyor's
adjudicated boundary survey.

## Licence and attribution

**Proprietary — all rights reserved.** See [LICENSE](LICENSE). The source, brand system and
method statements are published for review and deployment by the rights holder only.

Bundled open-source components and the required data attributions (Astro, React, Leaflet,
pdf-lib, SheetJS, GeographicLib, IBM Plex, OpenStreetMap, Open-Meteo) are itemised in
[THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). Map tiles © OpenStreetMap contributors;
elevation samples courtesy of the Open-Meteo elevation API; geodesic series by GeographicLib
(Karney).
