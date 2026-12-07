# Alethevis

**A platform for spatial instruments, computed in the browser.**
Live at **[alethevis.org](https://alethevis.org)**.

Alethevis is the platform layer for a decoupled set of single-purpose spatial applications: one
method standard, one SEO layer, a registry of instruments on `alethevis.org`, and independent
products on their own subdomains that keep their own release cadence. The instrument set is a
registry, not a fixed list — the entries below are the records that exist today:

| Application | Host | Status |
| --- | --- | --- |
| **Alethevis Core** (this repo) — terrain profile, polygon area, land units | `alethevis.org` | live |
| **TerraFact** — land suitability and environmental intelligence, part of the LandIQ ecosystem | `terrafact.alethevis.org` | beta |
| **MethodFlow** — research-methodology diagrams → LaTeX/TikZ, Word, Mermaid | `methodflow.alethevis.org` | live |

---

## Domains and redirects

| Host | Role |
| --- | --- |
| `https://www.alethevis.org` | **Canonical.** Every canonical link, `og:url`, sitemap entry and JSON-LD `url` is built from `SITE.url`. |
| `https://alethevis.org` | Apex; 308-redirected to `www` by the Vercel domain configuration (the record is DNS-only at Cloudflare, so the request reaches Vercel directly). |
| `https://terrafact.alethevis.org` | TerraFact — separate deployment. |
| `https://methodflow.alethevis.org` | MethodFlow — separate deployment. |
| `geodesia.online` and its legacy tool subdomains | **Retired**; 301-redirected at the Cloudflare edge to the matching Alethevis host. |

Changing the canonical host is one line (`SITE.url` in `src/seo/site.ts`), mirrored in
`astro.config.mjs` and `public/robots.txt`; canonical tags, Open Graph URLs, JSON-LD and the
sitemap all derive from it.

### Legacy redirect matrix (Cloudflare zone `geodesia.online`)

| Legacy host | 301 target (path and query preserved) |
| --- | --- |
| `geodesia.online`, `www.geodesia.online` | `https://www.alethevis.org` |
| `methodflow.geodesia.online` | `https://methodflow.alethevis.org` |
| `landiq.geodesia.online`, `terrafact.geodesia.online` | `https://terrafact.alethevis.org` |
| `matchdatum.geodesia.online`, `editpdf.geodesia.online` | `https://www.alethevis.org` |

Mail and hosting hosts (`mail`, `webmail`, `cpanel`, `autodiscover`, `autoconfig`, …) are
deliberately **not** redirected, so mailboxes and the control panel keep working.

The rules are **Single Redirect** entries in the zone's `http_request_dynamic_redirect` phase.
They only execute once the registrar delegates the domain to Cloudflare. `geodesia.online` is
registered at **Namecheap** and currently points at the parking nameservers
(`ns1/ns2.lander.d.parity.domains`), so requests never reach Cloudflare — which is why the rules
look "added but not working". Fix once, at the registrar:

> Namecheap → Domain List → `geodesia.online` → **Nameservers** → *Custom DNS* →
> `grant.ns.cloudflare.com`, `nicole.ns.cloudflare.com` → save. Delegation usually propagates
> within minutes and can take up to 48 h.

Verify at any time:

```bash
node scripts/verify-redirects.mjs          # nameserver delegation + every redirect, human-readable
node scripts/verify-redirects.mjs --json   # same checks, machine-readable
```

The script checks delegation first, then every status code and target, and exits non-zero while
anything is wrong.

### Worker hostname

The remaining legacy string in the source is the Cloudflare Worker that serves tiles and
elevation samples (`geodesia-proxy.254konzani.workers.dev`). It is infrastructure, not copy.
Renaming the worker means updating four places: the constant in `src/ui/tools/basemap.ts`, the
CSP in `vercel.json`, the tile allow-list in `public/sw.js`, and the QA allow-list in
`scripts/check-output.mjs`.

## Analytics

The site uses **Cloudflare Web Analytics**, chosen because it is cookieless: it counts aggregate page
views with path, referrer, country and Core Web Vitals, derives no cross-site identifier, writes
nothing to the browser, and never receives page inputs — so there is no consent banner and no personal
data to export. Coordinates, uploaded files and computed results are never sent to it.

- Configured in `src/seo/site.ts` as `ANALYTICS` (provider, public site token, beacon URL). The token
  identifies the destination site, not a visitor, and is safe to ship.
- The beacon is rendered once in `src/layouts/BaseLayout.astro`, production builds only
  (`import.meta.env.PROD`), so local dev traffic is not counted.
- CSP in `vercel.json` allows `https://static.cloudflareinsights.com` (script-src) and
  `https://cloudflareinsights.com` (connect-src) — nothing else analytics-related is permitted.
- **Disable:** empty `ANALYTICS.siteToken` and rebuild; the script is only emitted when the token is
  present. The `analytics:beacon` QA gate then fails until the check is relaxed, which is the intended
  behaviour (a deliberate switch, not silent drift).
- The dashboard lives in the Cloudflare account under **Web Analytics → alethevis.org**.

## The platform registry: adding an instrument or a product

Two registries in `src/seo/site.ts` are the single source of truth for the site. The header
navigation and footer, the home instrument grid and hub cards, the instrument and product
`ItemList` nodes, the `CollectionPage`, `Organization.hasPart` and `sitemap.xml` are all generated
from them. Adding to the platform is one record; no page template or metadata file is edited by
hand.

### Path 1 — a new instrument on the core domain (`TOOLS`)

1. Add one entry to `TOOLS` in `src/seo/site.ts`: `id`, `path`, `name`, `shortName`, `navLabel`,
   `eyebrow`, `metaTitle`, `metaDescription`, `h1`, `lede`, `keywords`, `blurb`, and optionally
   `sitemapPriority` (default `0.9`).
2. Add its id to `TOOL_ORDER` (this fixes navigation, footer, grid and sitemap order) and create
   the route page under `src/pages/`.
3. Build. The route's sitemap entry, `WebApplication` JSON-LD, `ItemList` entry, navigation link,
   footer link, home grid card and footer link follow from the registry record.

### Path 2 — a new product on its own subdomain (`ECOSYSTEM`)

1. Deploy the product on its own host under `alethevis.org`.
2. Add one entry to `ECOSYSTEM`: `id`, `name`, `host`, `url` (absolute `https://`), `status`,
   `statusLabel`, `execution`, `technical`, `description`, `tags`, `internal: false`, `cta`.
3. Rebuild. The hub card (glyph mapped by `id` in `src/ui/hub/HubFilter.tsx`), footer link,
   product `ItemList` entry, `Organization.hasPart` entry and its `WebApplication` JSON-LD node
   follow from the record.

A record with `internal: true` describes a product served by this site and carries a `path` (or a
URL that resolves to a built page). `node scripts/check-output.mjs` enforces both paths in the
`platform:registry-consistency` check: every `TOOLS` route must have a built page, every internal
`ECOSYSTEM` entry must resolve to one, and every external entry must be an absolute `https://` URL
on its declared host.

---

## What is in this repository

A **static, pre-rendered** Astro site with three React islands. There is no backend, no
database, no account system and no server-side computation: every result is produced in
the browser tab from the numbers you enter.

### Instruments

The instrument workspace is **map-first on a desktop screen**: the map pane holds roughly
70–80% of the viewport once the instrument is in view (the step controls sit in a narrow
column beside it), opens on satellite imagery, and has an **Expand map** view (button, or
Escape to leave) that gives the map the whole screen. Elevation lookups are debounced so a
click-by-click trace does not fire one request per vertex; failed lookups keep the line and
the input.

1. **Terrain Profile** — *default view.* Elevation cross-sections from two map clicks, a
   drawn route, a freehand trace (mouse, touch or pen), or an uploaded `CSV / TXT / XLSX`
   sheet. Returns distance, climb, descent, net change, min/max/mean elevation, per-station
   gradient, maximum gradient with the station it occurs at, and a slope classification —
   plus an interactive SVG profile, a station table and CSV/JSON/PDF export. A/B can be
   swapped (or a drawn line reversed) to read the profile in the opposite direction, and
   **Fit line** frames the whole line again after panning. A line that the 90 m elevation
   grid reports as flat is re-sampled from the finer terrarium tile DEM before being called
   flat.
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
├─ seo/         site.ts (instrument TOOLS + product ECOSYSTEM registries — the single source of
│                 truth — plus routes/nav derived from them), schema.ts (JSON-LD builders),
│                 content/* (page copy, including the shared platform standard)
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
- One JSON-LD `@graph` per page, generated from the registries: `Organization` (with
  `hasPart` listing every product), `WebSite`, a home `CollectionPage` whose `about` is the
  organisation and whose `mainEntity` is the product `ItemList`, the instrument `ItemList`,
  `SoftwareApplication`/`WebApplication` per instrument and product, `BreadcrumbList`,
  `TechArticle` and `FAQPage`.
- Per-page canonical URLs, unique keyword-led titles and descriptions, Open Graph +
  Twitter card with a generated 1200×630 preview.
- `sitemap.xml` generated at build time from the registry-derived route table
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
npm test               # vitest — 11 suites: geodesy, UTM/Krüger, polygon surfaces, terrain,
                       #   units, parsers, exports (PDF/CSV/JSON), the basemap chain,
                       #   the DEM sampler and the elevation-gap filler
npm run qa:accuracy    # independent UTM/area/CSF accuracy verification (45 assertions)
npm run qa             # static audit of dist/ — SEO, JSON-LD, platform registry consistency,
                       #   links, CSP, service worker, bundle (37 checks)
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
4. Point the ecosystem subdomains (`terrafact.`, `methodflow.`) at their own Vercel projects —
   they are separate deployments, deliberately decoupled from this one, and each is one
   `ECOSYSTEM` record on this site.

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
