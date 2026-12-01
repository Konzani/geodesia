/**
 * ALETHEVIS — JSON-LD STRUCTURED DATA
 * ---------------------------------------------------------------------------
 * Schema.org graphs emitted in <head>. Kept as plain builders so pages can
 * compose exactly the graph they need (and so the QA harness can validate).
 */

import {
  ECOSYSTEM,
  ENGINE,
  SITE,
  TOOLS,
  TOOL_ORDER,
  type EcosystemApp,
  type ToolDef,
  type ToolId,
} from './site';

export type JsonLd = Record<string, unknown>;

const abs = (path: string): string => new URL(path, SITE.url).href;

/** Stable node ids shared across builders, so the graph links itself. */
const ORG_ID = `${SITE.url}/#organization`;
const WEBSITE_ID = `${SITE.url}/#website`;
const PRODUCT_LIST_ID = `${SITE.url}/#products`;
const INSTRUMENT_LIST_ID = `${SITE.url}/#instruments`;

/** Organization node — authorship + contact for every page graph.
 *
 *  `hasPart` lists the platform registry: every product in ECOSYSTEM, on this
 *  domain or on its own subdomain, so the parent organisation owns the products
 *  in structured data rather than only linking to them in copy.
 */
export function organizationSchema(): JsonLd {
  return {
    '@type': 'Organization',
    '@id': ORG_ID,
    name: SITE.name,
    legalName: SITE.legalName,
    url: SITE.url,
    logo: {
      '@type': 'ImageObject',
      url: abs('/brand/alethevis-mark-512.png'),
      width: 512,
      height: 512,
    },
    image: abs(SITE.ogImage),
    email: SITE.email,
    description: SITE.description,
    foundingDate: SITE.founded,
    knowsAbout: [
      'Geodesy',
      'Land surveying',
      'WGS 84',
      'Elevation profiles',
      'Polygon area computation',
      'Cadastral measurement',
      'Geographic information systems',
    ],
    /** Registry-driven: one part per ECOSYSTEM record. */
    hasPart: ECOSYSTEM.map((app) => ({
      '@type': 'WebApplication',
      '@id': `${app.url}/#application`,
      name: app.name,
      url: app.url,
      applicationCategory: 'UtilitiesApplication',
    })),
  };
}

/** WebSite node — site identity, publisher, primary search action. */
export function websiteSchema(): JsonLd {
  return {
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    url: SITE.url,
    name: SITE.name,
    alternateName: SITE.domain,
    description: SITE.description,
    inLanguage: SITE.lang,
    publisher: { '@id': ORG_ID },
  };
}

/**
 * One product node per ECOSYSTEM record. The internal entry (Alethevis Core) is
 * part of this WebSite; subdomain products are separate applications owned by
 * the same organisation.
 */
export function productSchema(app: EcosystemApp): JsonLd {
  return {
    '@type': ['WebApplication', 'SoftwareApplication'],
    '@id': `${app.url}/#application`,
    name: app.name,
    url: app.url,
    description: app.description,
    applicationCategory: 'UtilitiesApplication',
    applicationSubCategory: 'Land measurement, environmental intelligence and research methodology',
    operatingSystem: 'Any (modern web browser)',
    browserRequirements: 'Requires JavaScript. No installation, no account.',
    isAccessibleForFree: true,
    inLanguage: SITE.lang,
    keywords: app.tags.join(', '),
    featureList: app.tags,
    publisher: { '@id': ORG_ID },
    parentOrganization: { '@id': ORG_ID },
    ...(app.internal ? { isPartOf: { '@id': WEBSITE_ID } } : {}),
  };
}

/** ItemList of every product in the platform registry. */
export function productListSchema(): JsonLd {
  return {
    '@type': 'ItemList',
    '@id': PRODUCT_LIST_ID,
    name: 'Alethevis platform products',
    description:
      'Applications in the Alethevis platform registry: instruments on the core domain and products on their own subdomains.',
    numberOfItems: ECOSYSTEM.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: ECOSYSTEM.map((app, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: app.name,
      url: app.url,
      description: app.description,
    })),
  };
}

/**
 * The hub page as a CollectionPage: the platform (organisation) is its subject,
 * the product registry is its main entity, and the instrument registry is part
 * of it. This is the node that tells search engines the home page is a platform
 * directory rather than a landing page for three tools.
 */
export function platformCollectionSchema(): JsonLd {
  return {
    '@type': 'CollectionPage',
    '@id': `${SITE.url}/#platform`,
    url: SITE.url,
    name: `${SITE.name} — spatial instrument platform`,
    description: SITE.description,
    isPartOf: { '@id': WEBSITE_ID },
    about: { '@id': ORG_ID },
    mainEntity: { '@id': PRODUCT_LIST_ID },
    hasPart: { '@id': INSTRUMENT_LIST_ID },
    inLanguage: SITE.lang,
    keywords: SITE.keywords.join(', '),
  };
}

/** SoftwareApplication node for one instrument. */
export function toolSchema(id: ToolId): JsonLd {
  const tool: ToolDef = TOOLS[id];
  return {
    '@type': ['WebApplication', 'SoftwareApplication'],
    '@id': `${abs(tool.path)}#application`,
    name: `${tool.name} — ${SITE.name}`,
    url: abs(tool.path),
    description: tool.metaDescription,
    applicationCategory: 'UtilitiesApplication',
    applicationSubCategory: 'Land surveying and geodesy',
    operatingSystem: 'Any (modern web browser)',
    browserRequirements: 'Requires JavaScript. No installation, no account.',
    isAccessibleForFree: true,
    inLanguage: SITE.lang,
    keywords: tool.keywords.join(', '),
    featureList: tool.keywords,
    offers: {
      '@type': 'Offer',
      price: '0',
      priceCurrency: 'USD',
      availability: 'https://schema.org/InStock',
    },
    publisher: { '@id': ORG_ID },
    author: { '@id': ORG_ID },
    softwareHelp: { '@type': 'CreativeWork', url: abs(`${tool.path}#method`) },
  };
}

/** ItemList of every instrument — used on the home page. */
export function toolListSchema(): JsonLd {
  return {
    '@type': 'ItemList',
    '@id': INSTRUMENT_LIST_ID,
    name: 'Alethevis instruments',
    numberOfItems: TOOL_ORDER.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: TOOL_ORDER.map((id, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: TOOLS[id].name,
      url: abs(TOOLS[id].path),
      description: TOOLS[id].blurb,
    })),
  };
}

/** BreadcrumbList from a trail of { label, href } (home is prepended). */
export function breadcrumbSchema(
  trail: Array<{ label: string; href: string }>,
  includeHome = true,
): JsonLd {
  const items = [
    ...(includeHome ? [{ label: 'Alethevis', href: '/' }] : []),
    ...trail,
  ];
  return {
    '@type': 'BreadcrumbList',
    '@id': `${abs(trail[trail.length - 1]?.href ?? '/')}#breadcrumb`,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.label,
      item: abs(item.href),
    })),
  };
}

/** FAQPage node. */
export function faqSchema(faqs: Array<{ q: string; a: string }>): JsonLd {
  return {
    '@type': 'FAQPage',
    mainEntity: faqs.map((faq) => ({
      '@type': 'Question',
      name: faq.q,
      acceptedAnswer: { '@type': 'Answer', text: faq.a },
    })),
  };
}

/** TechArticle for the method/formula documentation sections. */
export function methodArticleSchema(args: {
  headline: string;
  description: string;
  path: string;
  datePublished?: string;
  section?: string;
}): JsonLd {
  return {
    '@type': 'TechArticle',
    '@id': `${abs(args.path)}#method`,
    headline: args.headline,
    description: args.description,
    url: abs(args.path),
    inLanguage: SITE.lang,
    articleSection: args.section ?? 'Surveying methods',
    datePublished: args.datePublished ?? '2025-02-01',
    dateModified: new Date().toISOString().slice(0, 10),
    author: { '@id': ORG_ID },
    publisher: { '@id': ORG_ID },
    about: ENGINE.ellipsoid,
  };
}

/** Wrap nodes into a single @graph document. */
export function graph(...nodes: JsonLd[]): JsonLd {
  return {
    '@context': 'https://schema.org',
    '@graph': nodes.filter(Boolean),
  };
}
