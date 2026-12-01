/**
 * ALETHEVIS — PLATFORM COPY
 * ---------------------------------------------------------------------------
 * The platform standard is stated once here and reused by the home page and the
 * about page, so the guarantees an instrument or product must meet cannot drift
 * between pages. Facts (which products and instruments exist) are never written
 * here: they are read from the registries in `src/seo/site.ts`.
 */

import type { PlatformCopy } from './types';

export const PLATFORM_COPY: PlatformCopy = {
  eyebrow: 'Platform standard',
  heading: 'One standard, a registry of instruments',
  lede: 'Alethevis is a platform: one shared standard and a registry of instruments and products. The standard is the condition of entry, not a description of the current set — an instrument that cannot meet it does not ship under this name. Alethevis Core runs on this domain; TerraFact and MethodFlow run on their own subdomains, and both sets of records are held to the same four guarantees.',

  guarantees: [
    {
      title: 'Client-side execution',
      text: 'Every computation runs in the browser tab. Coordinates, survey sheets and raster files are read locally with the File API; no upload endpoint exists, so the input does not leave the device. A product that needs a server to compute sits outside the standard.',
    },
    {
      title: 'Stated method',
      text: 'Each figure is produced by a named method — Gaussian shoelace on projected metres, Karney ellipsoidal area on WGS 84, inverse geodesic distance, combined scale factor — and that method is printed beside the result rather than assumed.',
    },
    {
      title: 'Verifiable outputs',
      text: 'CSV, JSON under the alethevis.report/v1 schema and a PDF field report carry the parameters, the method block and an ISO-8601 timestamp, so a reviewer can re-derive the figure from the export alone.',
    },
    {
      title: 'Shared SEO layer',
      text: 'Title, description, canonical URL, structured data and sitemap entry are generated from one registry record per route. A new instrument inherits the full search contract without hand-written metadata.',
    },
  ],

  standard: [
    'Client-side execution — computation runs in the browser tab; no upload endpoint exists.',
    'Stated method — every figure is tied to a named formula printed beside it.',
    'Verifiable outputs — CSV, JSON (alethevis.report/v1) and PDF carry parameters, method and an ISO-8601 timestamp.',
    'Shared SEO layer — title, description, canonical, JSON-LD and sitemap entry are generated from one registry record per route.',
  ],

  registry: {
    heading: 'The instrument set is a registry, not a fixed list',
    paragraphs: [
      'The instruments on this domain are records in one instrument registry, each with a route, a name, and its own meta title and description. The hub grid, navigation, footer, sitemap and JSON-LD are generated from those records, so the set grows by adding a record rather than by editing page copy.',
      'The products linked from the hub are records in a second registry, which holds host, URL, status, execution model and description. Instruments live on the core domain; products keep their own subdomain and their own release cadence.',
    ],
    note: 'A new instrument is one registry record plus a route. A new product is one registry record. Neither requires a template change.',
  },

  join: {
    heading: 'How a product joins',
    lede: 'Products are members of the platform, not copies of this site. Joining means being listed and held to the standard.',
    steps: [
      'Deploy the product on its own host under alethevis.org, on its own release cadence.',
      'Record it once in the product registry: host, absolute URL, status, execution model and description.',
      'The hub card, footer link, product ItemList and Organization hasPart entry are generated from that record.',
      'Meet the four guarantees: computation in the browser tab, method stated beside the figure, exports that carry parameters and timestamp, metadata generated from the same registry.',
      'The registry record is the publication step; no page template or metadata file is edited by hand.',
    ],
  },
};
