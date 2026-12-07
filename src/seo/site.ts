/**
 * ALETHEVIS — SITE + CONTENT SOURCE OF TRUTH
 * ---------------------------------------------------------------------------
 * Every page, JSON-LD block, sitemap entry and social card reads from here so
 * titles, descriptions and canonical URLs can never drift apart.
 */

export const SITE = {
  name: 'Alethevis',
  legalName: 'Alethevis',
  domain: 'alethevis.org',
  url: 'https://www.alethevis.org',
  locale: 'en',
  lang: 'en',
  themeColor: '#0B1426',
  email: 'contact@alethevis.org',
  tagline: 'Land measurement and spatial calculators in the browser.',
  description:
    'Browser-based surveying calculators: parcel area from UTM, local X·Y or WGS 84 coordinates, elevation profiles and land-area conversion, with CSV, JSON and PDF reports that state their method.',
  shortDescription:
    'Parcel area, elevation profiles and land-unit conversion, computed in the browser.',
  founded: '2024',
  ogImage: '/og/alethevis-og.png',
  ogImageWidth: 1200,
  ogImageHeight: 630,
  ogImageAlt: 'Alethevis — a brass graticule and terrain mark on dark slate',
  keywords: [
    'alethevis',
    'land surveying calculators',
    'geospatial calculators',
    'browser-based survey tools',
    'area and elevation calculators',
    'land surveying tools',
    'terrain profile generator',
    'elevation profile from coordinates',
    'polygon area calculator',
    'land area calculator',
    'shoelace formula area',
    'geodesic area WGS84',
    'land unit converter',
    'hectares to acres',
    'gunta to acre',
    'rood to acre',
    'slope gradient calculator',
    'cadastral area calculator',
    'survey calculator online',
    'land suitability analysis',
    'research methodology diagram',
  ],
} as const;

/* ------------------------------------------------------------------ tools */

export type ToolId = 'terrain' | 'polygon' | 'converter';

export interface ToolDef {
  id: ToolId;
  /** Route without trailing slash, e.g. '/terrain-profile'. */
  path: string;
  name: string;
  shortName: string;
  /** Short label used in the header navigation, footer and compact link lists. */
  navLabel: string;
  eyebrow: string;
  metaTitle: string;
  metaDescription: string;
  h1: string;
  lede: string;
  keywords: string[];
  /** One-line description used in cards, sitemap and schema. */
  blurb: string;
  /** Sitemap priority for this route; instruments default to 0.9. */
  sitemapPriority?: number;
}

export const TOOLS: Record<ToolId, ToolDef> = {
  terrain: {
    id: 'terrain',
    path: '/terrain-profile',
    name: 'Terrain Profile',
    shortName: 'Profile',
    navLabel: 'Terrain Profile',
    sitemapPriority: 0.9,
    eyebrow: 'Instrument 01 · Elevation',
    metaTitle: 'Terrain Profile Generator — Elevation Cross-Sections | Alethevis',
    metaDescription:
      'Draw a line on satellite imagery, or switch to Terrain, and get an elevation cross-section with climb, descent, gradient and slope class, in your browser.',
    h1: 'Terrain profile generator for elevation cross-sections',
    lede:
      'Pick two points on the map, draw a route, or load a survey sheet — the instrument samples the ground along the line and returns a cross-section with climb, descent, gradient and slope classification. Every figure is traceable to a station in the table.',
    keywords: [
      'terrain profile generator',
      'elevation cross section tool',
      'elevation profile from coordinates',
      'elevation gain calculator',
      'slope gradient calculator',
      'route elevation profile',
      'DEM profile online',
    ],
    blurb:
      'Elevation cross-sections from two map clicks, a drawn route or an uploaded survey sheet, with climb, descent, gradient and slope class.',
  },
  polygon: {
    id: 'polygon',
    path: '/polygon-area',
    name: 'Polygon Area & Coordinate Engine',
    shortName: 'Area',
    navLabel: 'Polygon Area',
    sitemapPriority: 0.9,
    eyebrow: 'Instrument 02 · Area',
    metaTitle: 'Polygon Area Calculator — UTM, X/Y & Lat/Long | Alethevis',
    metaDescription:
      'Draw or paste a boundary on satellite imagery: grid, geodesic and ground area from UTM, X/Y or lat/long, with closure and per-leg checks, in your browser.',
    h1: 'Parcel area from UTM, local grid or geographic coordinates',
    lede:
      'Paste the boundary exactly as it came off the instrument — UTM eastings and northings, a local X/Y grid, or WGS 84 latitude and longitude in decimal or DMS — and the instrument returns the grid, geodesic and ground areas with every leg checked.',
    keywords: [
      'polygon area calculator',
      'UTM area calculator',
      'area from utm coordinates',
      'land area calculator coordinates',
      'shoelace formula calculator',
      'geodesic area WGS84',
      'grid area ground area CSF',
      'cadastral area calculator',
      'hectares acres square feet',
    ],
    blurb:
      'Parcel area from UTM, X/Y or lat/long: grid, geodesic and ground surfaces, per-leg checks, closure and a full unit breakdown.',
  },
  converter: {
    id: 'converter',
    path: '/land-unit-converter',
    name: 'Land Area Unit Converter',
    shortName: 'Converter',
    navLabel: 'Unit Converter',
    sitemapPriority: 0.8,
    eyebrow: 'Instrument 03 · Units',
    metaTitle: 'Land Area Unit Converter — Hectares, Acres, Guntas | Alethevis',
    metaDescription:
      'Convert land area between m², hectares, ares, km², ft², yd², acres, square miles, roods, guntas and decimals — exact factors and every unit at once.',
    h1: 'Land area unit converter for cadastral and agricultural parcels',
    lede:
      'One value in, every unit out. Exact factors, grouped by metric, imperial and cadastral practice, with the Kenyan agricultural units (gunta, rood, decimal) surveyors actually quote to clients.',
    keywords: [
      'land area unit converter',
      'hectares to acres',
      'gunta to acre',
      'rood to acre',
      'square metres to hectares',
      'decimal to square feet',
      'acres to square metres',
      'cadastral unit conversion',
    ],
    blurb:
      'Every land unit at once — metric, imperial and Kenyan cadastral/agricultural — with exact factors and a dimensions helper.',
  },
};

export const TOOL_ORDER: ToolId[] = ['terrain', 'polygon', 'converter'];

/* ------------------------------------------------------------- ecosystem */

export interface EcosystemApp {
  id: string;
  name: string;
  /** Previous or internal name, shown as an alias when the live brand differs. */
  aka?: string;
  host: string;
  url: string;
  status: 'LIVE' | 'BETA' | 'CORE';
  statusLabel: string;
  execution: 'Client-Side Execution' | 'Hosted Application';
  description: string;
  /** One line of technical specifics shown on the hub card. */
  technical: string;
  tags: string[];
  internal: boolean;
  cta: string;
  /** Route for internal apps. */
  path?: string;
}

export const ECOSYSTEM: EcosystemApp[] = [
  {
    id: 'core',
    name: 'Alethevis',
    host: 'alethevis.org',
    url: 'https://www.alethevis.org',
    status: 'CORE',
    statusLabel: 'LIVE',
    execution: 'Client-Side Execution',
    description:
      'Parcel area, elevation profiles and land-unit conversion in one workspace: draw on a map, paste UTM, local X·Y or WGS 84 coordinates, or import a CSV/XLSX table, and export CSV, JSON or a PDF field report.',
    technical:
      'Input: map drawing, coordinates or a table → Output: area, profile, unit cards, CSV/JSON/PDF',
    tags: ['Terrain profile', 'Polygon area', 'Unit converter'],
    internal: true,
    cta: 'Open workspace',
    path: '/terrain-profile',
  },
  {
    id: 'landiq',
    name: 'TerraFact',
    host: 'terrafact.alethevis.org',
    url: 'https://terrafact.alethevis.org',
    status: 'BETA',
    statusLabel: 'BETA',
    execution: 'Client-Side Execution',
    description:
      'Land suitability and environmental intelligence, part of the LandIQ ecosystem. Clip a drawn parcel against browser-local Cloud-Optimized GeoTIFFs and score the land against a crop profile; the imagery never leaves the machine.',
    technical:
      'Input: a drawn parcel + browser-local COG raster → Output: per-crop suitability scores and an environmental profile',
    tags: ['Land suitability', 'COG / GeoTIFF', 'Spatial clipping'],
    internal: false,
    cta: 'Open TerraFact',
  },
  {
    id: 'methodflow',
    name: 'MethodFlow',
    host: 'methodflow.alethevis.org',
    url: 'https://methodflow.alethevis.org',
    status: 'LIVE',
    statusLabel: 'LIVE',
    execution: 'Client-Side Execution',
    description:
      'Research-methodology diagrams for theses and papers. Compose the method flow, then export a publication-ready figure.',
    technical:
      'Input: the steps of a research methodology → Output: LaTeX (TikZ) figure, editable Word document, Mermaid source',
    tags: ['LaTeX / TikZ', 'Word export', 'Mermaid'],
    internal: false,
    cta: 'Open MethodFlow',
  },
];

/* ------------------------------------------------------------------ routes */

export interface NavItem {
  label: string;
  href: string;
  kind: 'primary' | 'tool' | 'meta';
}

/**
 * Primary navigation. Instrument entries are derived from TOOLS so a new
 * instrument appears in the header by adding its registry record — no second
 * list to keep in step.
 */
export const NAV: NavItem[] = [
  { label: 'Workspace', href: '/#workspace', kind: 'primary' },
  ...TOOL_ORDER.map((id): NavItem => ({
    label: TOOLS[id].navLabel,
    href: TOOLS[id].path,
    kind: 'tool',
  })),
  { label: 'About', href: '/about', kind: 'meta' },
];

/**
 * Indexable routes, used by the sitemap and by static link Q/A. Instrument
 * routes are derived from the registry, so adding a TOOLS entry adds its
 * sitemap URL automatically; only non-instrument pages are listed by hand.
 */
export const ROUTES: Array<{ path: string; priority: number; changefreq: string }> = [
  { path: '/', priority: 1, changefreq: 'weekly' },
  ...TOOL_ORDER.map((id) => ({
    path: TOOLS[id].path,
    priority: TOOLS[id].sitemapPriority ?? 0.9,
    changefreq: 'monthly',
  })),
  { path: '/about', priority: 0.4, changefreq: 'yearly' },
];

/* ------------------------------------------------------------ engineering */

/** Datum + method statements reused in copy and JSON-LD. */
export const ENGINE = {
  name: 'Alethevis',
  datum: 'WGS 84',
  ellipsoid: 'WGS 84 (a = 6 378 137 m, 1/f = 298.257223563)',
  projection: 'UTM — WGS 84 transverse Mercator, zone 1–60, hemisphere-aware, FE 500 000 m, FN 10 000 000 m south, k0 = 0.9996',
  areaMethods: [
    'Grid area: Gaussian shoelace (planar trapezoid) on projected X/Y or UTM coordinates in metres',
    'Geodesic area: ellipsoidal polygon area on WGS 84 (Karney series)',
    'Ground area: grid area reduced by the combined scale factor, CSF = k · EF',
  ],
  distanceMethods:
    'Inverse geodesic on WGS 84 for the ellipsoidal surface; planar distance and grid bearing on projected UTM or X/Y coordinates',
  runtime: 'Browser (client-side; no data leaves the device)',
  basemap:
    'Three cached raster layers, each with its own ordered fallback chain: Satellite (Esri World Imagery, default, with an optional place and boundary label overlay), Terrain (Thunderforest styling over OpenStreetMap data via the Alethevis edge, then Esri World Topographic, OpenTopoMap and OSM) and Streets (CARTO Voyager, then OSM); tiles are cached at the Alethevis edge where they pass through it and again in the browser by a service worker',
  exports: ['CSV', 'JSON (schema alethevis.report/v1)', 'PDF field report (pdf-lib)'],
} as const;

/** Human-readable statement of the tool contract shown in footers. */
export const DISCLAIMER =
  'Alethevis computes with published geodesic formulae for planning, verification and coursework. It is not a substitute for a licensed surveyor’s adjudicated boundary survey.';

export const COPYRIGHT_YEAR = 2026;

/* -------------------------------------------------------------- analytics */

/**
 * Privacy-preserving analytics.
 *
 * Cloudflare Web Analytics is cookieless: it counts aggregate page views with
 * referrer, country and Core Web Vitals, derives no cross-site identifier,
 * writes nothing to the browser, and never receives page inputs — so there is
 * no consent banner and no personal data to export. The token is the public
 * beacon token of the Web Analytics site for alethevis.org; it identifies the
 * destination, not the visitor.
 *
 * To disable analytics completely, empty `siteToken` and rebuild: the beacon
 * script is only rendered when the token is present.
 */
export const ANALYTICS = {
  provider: 'cloudflare',
  /** Public beacon token from Cloudflare Web Analytics — safe to ship. */
  siteToken: '0518e6b78c6840c7b46297355f89e6f4',
  beaconUrl: 'https://static.cloudflareinsights.com/beacon.min.js',
} as const;
