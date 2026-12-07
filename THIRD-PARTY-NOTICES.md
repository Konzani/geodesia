# Third-party notices

Alethevis is built on open-source software and open geospatial data. This file records
what is bundled, under which licence, and what attribution is required in the shipped
product. It is documentation, not legal advice.

## Bundled libraries (installed from npm, shipped in the client bundle)

| Component | Version | Licence | How it ships | Attribution |
| --- | --- | --- | --- | --- |
| [Astro](https://astro.build) | 7.x | MIT | Static build tool (not shipped at runtime beyond island loader) | `astro` copyright © Astro contributors |
| [React / React DOM](https://react.dev) | 19.x | MIT | First-load island runtime | © Meta Platforms, Inc. and affiliates |
| [Leaflet](https://leafletjs.com) | 1.9.4 | BSD-2-Clause | Lazy chunk (map only) | © Volodymyr Agafonkin, © CloudMade |
| [pdf-lib](https://pdf-lib.js.org) | 1.17.1 | MIT | Lazy chunk (PDF export only) | © Andrew Dillon |
| [SheetJS xlsx](https://sheetjs.com) | 0.18.5 | Apache-2.0 | Lazy chunk (XLSX upload only) | © SheetJS LLC |
| [geographiclib-geodesic](https://geographiclib.sourceforge.io/) | 2.2.0 | MIT | Maths core (shipped) | © Charles F. F. Karney |
| [IBM Plex Sans / Mono](https://github.com/IBM/plex) | via @fontsource | SIL Open Font License 1.1 | Self-hosted WOFF2, latin subset | © IBM Corp. |
| [@fontsource](https://fontsource.org) | 5.x | MIT | Font packaging | © Fontsource contributors |

### Notes

- **No projection library is bundled.** UTM forward/inverse is the in-house Krüger order-6
  series in `src/math/utm.ts`. `proj4` appears only as a **development dependency**, imported
  by `scripts/verify-accuracy.mjs` as an independent oracle for the test run — it is never
  referenced by `src/`, never bundled, and no proj4 chunk is emitted by the build.

- **SheetJS xlsx 0.18.5** is the last version published to the public npm registry; later
  releases are distributed by SheetJS directly. It is used only to read a spreadsheet the
  user selects, runs entirely client-side, and is loaded lazily on first XLSX upload — it is
  never part of the first-load bundle. If the SheetJS registry build is adopted later, replace
  the dependency and re-run `npm run build` plus the export tests.
- **pdf-lib** is imported dynamically inside `buildPDF`, so its ~400 kB chunk is fetched only
  when a user exports a PDF.
- **Leaflet** is imported dynamically when a map panel mounts; there is a text-only fallback
  path for every map interaction (manual coordinate entry and file upload).

## Data services and tile attribution (runtime, not bundled)

| Service | Use | Required attribution / terms |
| --- | --- | --- |
| [Esri World Imagery](https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9) raster tiles | **Default basemap**, high-resolution aerial imagery (plots and field boundaries legible from zoom 16) | `Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community` — rendered in the Leaflet attribution control. Served from `server.arcgisonline.com` without an API key under Esri's public tile terms. |
| [Esri Reference (World Boundaries and Places)](https://www.arcgis.com/home/item.html?id=2fcb126a2d1b4b0f8b9a5b6b7d2f7b4a) raster tiles | Optional transparent label overlay drawn over the imagery ("Labels" toggle) | `Labels © Esri, HERE, Garmin, OpenStreetMap contributors` — rendered in the Leaflet attribution control. |
| [Thunderforest](https://www.thunderforest.com/) map tiles (via the Alethevis Cloudflare Worker) | **Terrain** layer, and automatic fallback for the other layers | `Maps © Thunderforest · Data © OpenStreetMap contributors` — rendered in the Leaflet attribution control. The worker is operated by Alethevis and caches tiles at Cloudflare's edge (`Cache-Control: immutable`) so requests do not hit the provider's origin on every view. |
| [Esri World Topographic](https://www.arcgis.com/home/item.html?id=67372ff42cd145319639a2e09bcb1b41) raster tiles | Terrain layer's first fallback, and imagery fallback | `Tiles © Esri — Esri, HERE, Garmin, USGS, NGA, and the GIS user community` |
| [OpenTopoMap](https://opentopomap.org) raster tiles | Terrain layer fallback | `Map data © OpenStreetMap contributors, SRTM · Style © OpenTopoMap (CC-BY-SA)` |
| [CARTO basemaps](https://carto.com/attributions) (Voyager) | **Streets** layer | `© OpenStreetMap contributors © CARTO` |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) tiles | Final basemap fallback for the satellite/terrain/streets chains | `© OpenStreetMap contributors`, per the [OSM tile usage policy](https://operations.osmfoundation.org/policies/tiles/). Last resort only; the Alethevis edge cache and the service worker keep traffic away from this endpoint. |
| [Open-Meteo Elevation API](https://open-meteo.com/en/docs/elevation-api) | Elevation fallback when the Alethevis edge service is unavailable | Free for non-commercial use; data derived from public DEM sources (Copernicus GLO-90, ~90 m). Attribution shown in the PDF report notes. |
| [Cloudflare Web Analytics](https://www.cloudflare.com/web-analytics/) | Cookieless, aggregate page analytics | No cookies, no local storage, no cross-site identifiers, no fingerprinting: page views, path, referrer, country and Core Web Vitals only. No consent banner is required and no personal data is collected. The public beacon token lives in `ANALYTICS` in `src/seo/site.ts`; the script is emitted in production builds only. |
| [Mapzen / AWS Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) (terrarium PNGs, `elevation-tiles-prod`) | Second-opinion elevation source when the 90 m grid reports a line as flat | Terrain Tiles are assembled from public-domain sources (SRTM, GMTED, NED, ETOPO1) and distributed as open data on AWS Open Data; attribution in the profile status line and report notes. Read client-side from `s3.amazonaws.com`, cached by the service worker. |

The client also installs a service worker (`public/sw.js`) that keeps its own bounded cache of
map tiles and hashed build assets on the user's device. That cache is local to the browser, is
never shared, and can be cleared by the user at any time.

Alethevis does not bundle or redistribute map tiles, elevation data or any other third-party
dataset — those are fetched by the browser at run time, by the user's own client.

## Geodesic algorithms

The ellipsoidal algorithms implemented by GeographicLib follow C. F. F. Karney,
*Algorithms for geodesics*, Journal of Geodesy 87(1), 43–55 (2013),
<https://doi.org/10.1007/s00190-012-0578-z>, and *Geodesics on an ellipsoid of revolution*
(arXiv:1102.1215). The published method statements in `src/seo/content/` cite these algorithms
so a reviewer can reproduce a result independently.

## Fonts

IBM Plex Sans and IBM Plex Mono are self-hosted from the `@fontsource` packages as latin-subset
WOFF2 files (98 kB total, three preloaded). They are licensed under the SIL Open Font License
1.1, which permits embedding and redistribution; the OFL notice travels with the packages in
`node_modules/@fontsource/*/LICENSE`. No Google Fonts request is made at runtime.
