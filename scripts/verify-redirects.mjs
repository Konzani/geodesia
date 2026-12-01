/**
 * ALETHEVIS — legacy-domain redirect verification.
 *
 * The retired brand's hosts are redirected with Cloudflare Single Redirect rules
 * (zone `geodesia.online`, phase http_request_dynamic_redirect). Those rules can
 * only run once the domain's nameservers point at Cloudflare; until the registrar
 * (Namecheap) is switched to `grant/nicole.ns.cloudflare.com`, traffic still
 * resolves to the parking/lander service and nothing redirects.
 *
 * Usage:  node scripts/verify-redirects.mjs [--json]
 * Exit 0 only when every redirect returns 301 with the expected target.
 */
import { resolveNs } from 'node:dns/promises';

const EXPECTED_NAMESERVERS = ['grant.ns.cloudflare.com', 'nicole.ns.cloudflare.com'];

/** Legacy URL → expected canonical target (path and query preserved). */
const MATRIX = [
  ['https://geodesia.online/', 'https://www.alethevis.org/'],
  ['https://geodesia.online/terrain-profile?utm=old', 'https://www.alethevis.org/terrain-profile?utm=old'],
  ['https://www.geodesia.online/polygon-area', 'https://www.alethevis.org/polygon-area'],
  ['https://methodflow.geodesia.online/', 'https://methodflow.alethevis.org/'],
  ['https://methodflow.geodesia.online/docs/x?q=1', 'https://methodflow.alethevis.org/docs/x?q=1'],
  ['https://landiq.geodesia.online/', 'https://terrafact.alethevis.org/'],
  ['https://matchdatum.geodesia.online/', 'https://www.alethevis.org/'],
];

const asJson = process.argv.includes('--json');

async function checkNameservers() {
  try {
    const servers = (await resolveNs('geodesia.online')).map((value) => value.toLowerCase()).sort();
    const onCloudflare = EXPECTED_NAMESERVERS.every((ns) => servers.includes(ns));
    return { servers, onCloudflare };
  } catch (error) {
    return { servers: [], onCloudflare: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function checkRedirect(from, to) {
  const started = Date.now();
  try {
    const response = await fetch(from, {
      redirect: 'manual',
      headers: { 'User-Agent': 'alethevis-redirect-check/1.0', 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(20_000),
    });
    const location = response.headers.get('location') ?? '';
    return {
      from,
      expected: to,
      status: response.status,
      location,
      ok: response.status === 301 && location === to,
      ms: Date.now() - started,
    };
  } catch (error) {
    return {
      from,
      expected: to,
      status: 0,
      location: '',
      ok: false,
      error: error instanceof Error ? error.message : String(error),
      ms: Date.now() - started,
    };
  }
}

const nameservers = await checkNameservers();
const results = [];
for (const [from, to] of MATRIX) results.push(await checkRedirect(from, to));

const failures = results.filter((result) => !result.ok);
const report = {
  nameservers,
  results,
  passed: results.length - failures.length,
  total: results.length,
  ok: failures.length === 0 && nameservers.onCloudflare,
};

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(
    `Nameservers for geodesia.online: ${nameservers.servers.join(', ') || '(unresolved)'}` +
      `${nameservers.onCloudflare ? ' ✓ Cloudflare' : ' ✗ not Cloudflare — redirect rules cannot run yet'}`,
  );
  for (const result of results) {
    const state = result.ok ? 'PASS' : 'FAIL';
    console.log(
      `${state} ${result.status || '---'} ${result.from}` +
        (result.ok ? '' : ` → got ${result.location || result.error || 'no Location'}; expected ${result.expected}`),
    );
  }
  console.log(`\n${report.passed}/${report.total} redirects correct${report.ok ? '' : ' — see failures above'}`);
  if (!nameservers.onCloudflare) {
    console.log(
      'Action: registrar (Namecheap) → Domain List → geodesia.online → Nameservers → Custom DNS → ' +
        `${EXPECTED_NAMESERVERS.join(', ')}. The Cloudflare rules are already in place; delegation is the only blocker.`,
    );
  }
}

process.exit(report.ok ? 0 : 1);
