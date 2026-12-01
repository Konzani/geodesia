#!/usr/bin/env node
/**
 * ALETHEVIS — brand asset generator
 * ---------------------------------------------------------------------------
 * Produces the raster derivatives of the permanent channel mark and the Open
 * Graph social preview card. Run once and commit the output; the Vercel build
 * does NOT depend on this script.
 *
 *   node scripts/generate-brand-assets.mjs
 *
 * Steps
 *  1. sharp: mark SVG (48u grid) → favicon PNGs (32/180/192/512).
 *  2. OG card: render scripts/og-card.html at exactly 1200×630.
 *       a. headless Edge/Chrome screenshot (preferred: real IBM Plex webfonts)
 *       b. sharp rasterisation of a font-free/fallback SVG (never fails)
 *  3. Prints a manifest of what was written.
 */
import { execFile, spawn } from 'node:child_process';
import { copyFile, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { existsSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const brandDir = join(root, 'public', 'brand');
const ogDir = join(root, 'public', 'og');
const MARK = join(brandDir, 'alethevis-mark.svg');
/** Persistent headless-browser profile: a fresh one costs a minute of first-run setup. */
const PROFILE_DIR = join(tmpdir(), 'alethevis-brand-profile');

const written = [];
const note = (line) => {
  written.push(line);
  console.log('  ' + line);
};

async function ensureDirs() {
  await mkdir(brandDir, { recursive: true });
  await mkdir(ogDir, { recursive: true });
}

/* ------------------------------------------------------------------ icons */
async function buildIcons() {
  console.log('Icons from the channel mark…');
  const mark = await readFile(MARK);
  const targets = [
    { file: 'alethevis-mark-32.png', size: 32 },
    { file: 'alethevis-mark-192.png', size: 192 },
    { file: 'alethevis-mark-512.png', size: 512 },
    { file: 'alethevis-apple-180.png', size: 180 },
  ];
  for (const { file, size } of targets) {
    const out = join(brandDir, file);
    await sharp(mark, { density: Math.max(72, Math.ceil((size / 48) * 72 * 2)) })
      .resize(size, size, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png({ compressionLevel: 9 })
      .toFile(out);
    note(`${file} (${size}×${size})`);
  }
}

/* --------------------------------------------------------------- OG card */
const BROWSERS = [
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
];

function findBrowser() {
  if (process.env.ALETHEVIS_BROWSER && existsSync(process.env.ALETHEVIS_BROWSER)) {
    return process.env.ALETHEVIS_BROWSER;
  }
  return BROWSERS.find((candidate) => existsSync(candidate)) ?? null;
}

/** Copy the card + webfonts into a space-free temp directory so file:// URLs work. */
/* ------------------------------------------------------------------ card */
async function stageCard() {
  const stage = join(tmpdir(), `alethevis-og-${Date.now()}`);
  await mkdir(join(stage, 'fonts'), { recursive: true });
  const html = await readFile(join(root, 'scripts', 'og-card.html'), 'utf8');
  const fontFiles = [
    ['ibm-plex-sans', 'ibm-plex-sans-latin-400-normal.woff2'],
    ['ibm-plex-sans', 'ibm-plex-sans-latin-500-normal.woff2'],
    ['ibm-plex-sans', 'ibm-plex-sans-latin-600-normal.woff2'],
    ['ibm-plex-mono', 'ibm-plex-mono-latin-400-normal.woff2'],
    ['ibm-plex-mono', 'ibm-plex-mono-latin-500-normal.woff2'],
  ];
  for (const [pkg, file] of fontFiles) {
    const from = join(root, 'node_modules', '@fontsource', pkg, 'files', file);
    if (existsSync(from)) await copyFile(from, join(stage, 'fonts', file));
  }
  const patched = html.replaceAll(
    /\.\.\/node_modules\/@fontsource\/[^)]+\/([a-z0-9-]+\.woff2)/g,
    './fonts/$1',
  );
  const target = join(stage, 'og-card.html');
  await writeFile(target, patched, 'utf8');
  return { stage, target };
}

/**
 * Run the browser, poll for the screenshot, and hard-kill the process tree.
 * Chromium headless on Windows happily outlives its parent, so we never wait on
 * the child's exit code alone.
 */
function runBrowser(binary, args, outputPath, timeoutMs = 90_000) {
  return new Promise((resolvePromise) => {
    let child;
    try {
      child = spawn(binary, args, { windowsHide: true, stdio: 'ignore', detached: false });
    } catch (error) {
      resolvePromise({ ok: false, reason: error.message });
      return;
    }

    const started = Date.now();
    let settled = false;
    const finish = async (ok) => {
      if (settled) return;
      settled = true;
      clearInterval(poll);
      clearTimeout(deadline);
      // Kill the tree: Chromium spawns renderer/GPU children that keep running.
      if (child.pid) {
        await new Promise((done) => {
          execFile(
            'taskkill',
            ['/PID', String(child.pid), '/T', '/F'],
            { windowsHide: true, timeout: 10_000 },
            () => done(),
          );
        }).catch(() => {});
      }
      try {
        child.kill('SIGKILL');
      } catch {
        /* already gone */
      }
      resolvePromise(ok ? { ok: true } : { ok: false, reason: 'browser did not produce a screenshot' });
    };

    const poll = setInterval(async () => {
      if (!settled && existsSync(outputPath)) {
        try {
          const size = (await stat(outputPath)).size;
          if (size > 2048) {
            await finish(true);
            return;
          }
        } catch {
          /* still writing */
        }
      }
      if (Date.now() - started > timeoutMs) await finish(false);
    }, 250);

    const deadline = setTimeout(() => finish(false), timeoutMs + 2_000);
    child.on('exit', () => {
      setTimeout(() => finish(existsSync(outputPath) && statSync(outputPath).size > 2048), 500);
    });
  });
}

async function screenshotCard() {
  const browser = findBrowser();
  if (!browser) {
    console.log('  no Chromium-family browser found — falling back to vector rasterisation');
    return null;
  }
  const { stage, target } = await stageCard();
  const out = join(ogDir, 'alethevis-og.png');
  await rm(out, { force: true }).catch(() => {});
  await mkdir(PROFILE_DIR, { recursive: true });
  const fileUrl =
    'file:///' +
    target
      .replaceAll('\\', '/')
      .replace(/^\/+/, '')
      .split('/')
      .map(encodeURIComponent)
      .join('/');
  const args = [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    // allow the staged file:// page to load the copied IBM Plex WOFF2 faces
    '--allow-file-access-from-files',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--disable-sync',
    '--disable-background-networking',
    '--disable-renderer-backgrounding',
    '--force-device-scale-factor=1',
    '--window-size=1200,630',
    '--screenshot=' + out,
    '--user-data-dir=' + PROFILE_DIR,
    fileUrl,
  ];
  console.log(`  browser: ${basename(browser)}`);
  const result = await runBrowser(browser, args, out);
  await rm(stage, { recursive: true, force: true }).catch(() => {});
  if (!result.ok || !existsSync(out)) {
    console.log(`  screenshot failed: ${result.reason ?? 'unknown'}`);
    return null;
  }
  const meta = await sharp(out).metadata();
  if (meta.width !== 1200 || meta.height !== 630) {
    console.log(`  unexpected dimensions ${meta.width}×${meta.height}`);
    return null;
  }
  return out;
}

/**
 * Deterministic, font-fallback vector twin of the social card.
 * Dark slate ground, off-white + brass marks, hairline graticule, flat fills
 * only — no gradients and no glow anywhere in the card.
 */
function cardSvg(markDataUri) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <pattern id="graticule" width="40" height="40" patternUnits="userSpaceOnUse">
      <path d="M40 0H0V40" fill="none" stroke="rgba(232,228,217,0.05)" stroke-width="1"/>
    </pattern>
  </defs>

  <!-- ground + hairline graticule -->
  <rect width="1200" height="630" fill="#0B1426"/>
  <rect width="1200" height="630" fill="url(#graticule)"/>

  <!-- survey frame with corner ticks -->
  <rect x="28.5" y="28.5" width="1143" height="573" fill="none" stroke="rgba(232,228,217,0.16)"/>
  <g fill="none" stroke="rgba(232,228,217,0.55)">
    <path d="M28 39V28H39"/><path d="M1161 28H1172V39"/>
    <path d="M28 591V602H39"/><path d="M1172 591V602H1161"/>
  </g>

  <!-- brand row -->
  <image href="${markDataUri}" x="86" y="78" width="54" height="54"/>
  <text x="154" y="116" font-family="Consolas, 'Liberation Mono', monospace" font-size="27" font-weight="500" letter-spacing="3.6" fill="#E8E4D9">ALETHEVIS</text>
  <line x1="352" y1="92" x2="352" y2="118" stroke="rgba(232,228,217,0.22)"/>
  <text x="368" y="110" font-family="Consolas, 'Liberation Mono', monospace" font-size="11.5" letter-spacing="2.1" fill="#A6AFBE">SPATIAL INSTRUMENTS</text>
  <g font-family="Consolas, 'Liberation Mono', monospace" font-size="10.5" letter-spacing="1.4" text-anchor="end" fill="#A6AFBE">
    <text x="1114" y="97">WGS 84</text>
    <text x="1114" y="117">CLIENT-SIDE EXECUTION</text>
  </g>

  <!-- headline -->
  <text x="86" y="262" font-family="'Segoe UI', Helvetica, Arial, sans-serif" font-size="54" font-weight="600" letter-spacing="-1.7" fill="#E8E4D9">Terrain, area and units —</text>
  <text x="86" y="319" font-family="'Segoe UI', Helvetica, Arial, sans-serif" font-size="54" font-weight="600" letter-spacing="-1.7" fill="#B08D3F">computed in the browser.</text>
  <g font-family="'Segoe UI', Helvetica, Arial, sans-serif" font-size="17" fill="#C2C7CF">
    <text x="86" y="376">Elevation cross-sections, parcel areas from coordinates, and land</text>
    <text x="86" y="401">unit conversion. Verified geodesic maths, CSV/JSON/PDF export.</text>
  </g>

  <!-- instrument figure -->
  <text x="726" y="139" font-family="Consolas, 'Liberation Mono', monospace" font-size="9.5" letter-spacing="1.5" fill="#7E8CA3">FIG. 1 — CROSS-SECTION</text>
  <g transform="translate(726,122)">
    <g stroke="rgba(232,228,217,0.10)" stroke-width="1">
      <line x1="0" y1="40" x2="430" y2="40"/><line x1="0" y1="80" x2="430" y2="80"/>
      <line x1="0" y1="120" x2="430" y2="120"/><line x1="0" y1="160" x2="430" y2="160"/>
    </g>
    <path d="M0 160 L22 152 L45 154 L68 143 L90 132 L112 112 L135 106 L158 93 L180 79 L203 59 L225 44 L248 62 L270 74 L293 87 L315 100 L338 111 L360 122 L383 128 L405 133 L430 138 L430 190 L0 190 Z" fill="rgba(169,188,203,0.12)"/>
    <path d="M0 160 L22 152 L45 154 L68 143 L90 132 L112 112 L135 106 L158 93 L180 79 L203 59 L225 44 L248 62 L270 74 L293 87 L315 100 L338 111 L360 122 L383 128 L405 133 L430 138" fill="none" stroke="#A9BCCB" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="225" cy="44" r="4" fill="#B08D3F"/>
    <line x1="225" y1="38" x2="225" y2="24" stroke="#B08D3F"/>
    <text x="225" y="18" text-anchor="middle" font-family="Consolas, 'Liberation Mono', monospace" font-size="9.5" letter-spacing="0.9" fill="#B08D3F">2 148 m</text>
    <line x1="0" y1="190" x2="430" y2="190" stroke="rgba(232,228,217,0.38)"/>
    <text x="0" y="184" font-family="Consolas, 'Liberation Mono', monospace" font-size="9.5" fill="#7E8CA3">A</text>
    <text x="430" y="184" text-anchor="end" font-family="Consolas, 'Liberation Mono', monospace" font-size="9.5" fill="#7E8CA3">B</text>
  </g>

  <!-- instrument index -->
  <line x1="86" y1="512" x2="1114" y2="512" stroke="rgba(232,228,217,0.14)"/>
  <g font-family="Consolas, 'Liberation Mono', monospace" font-size="11.5" letter-spacing="1.3" fill="#C2C7CF">
    <text x="86" y="540"><tspan fill="#B08D3F">01</tspan>  TERRAIN PROFILE</text>
    <text x="286" y="540"><tspan fill="#B08D3F">02</tspan>  POLYGON AREA</text>
    <text x="476" y="540"><tspan fill="#B08D3F">03</tspan>  LAND UNITS</text>
    <text x="1114" y="540" text-anchor="end" letter-spacing="1.1" fill="#E8E4D9">alethevis.org</text>
  </g>
</svg>`;
}

/** Write the vector twin so the SVG source can never drift from the raster. */
async function writeCardSvg() {
  const mark = await readFile(MARK);
  const svg = cardSvg(`data:image/svg+xml;base64,${mark.toString('base64')}`);
  await writeFile(join(ogDir, 'alethevis-og.svg'), svg, 'utf8');
  note('alethevis-og.svg (vector twin, 1200×630)');
  return svg;
}

async function rasteriseCard(svg) {
  const out = join(ogDir, 'alethevis-og.png');
  await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out);
  return out;
}

async function buildOG() {
  console.log('Open Graph card…');
  const svg = await writeCardSvg();
  const skipBrowser = process.env.ALETHEVIS_SKIP_BROWSER === '1';
  let out = skipBrowser ? null : await screenshotCard();
  if (!out) {
    console.log('  using deterministic vector rasterisation');
    out = await rasteriseCard(svg);
  }
  // The HTML card source stays at scripts/og-card.html for design review; it is
  // deliberately not copied under public/, because everything there ships and an
  // .html file inside dist/ would be treated as a route by the output audit.
  const size = await stat(out);
  const meta = await sharp(out).metadata();
  note(`alethevis-og.png (${meta.width}×${meta.height}, ${(size.size / 1024).toFixed(1)} KB)`);
}

await ensureDirs();
await buildIcons();
await buildOG();

console.log(`\nDone — ${written.length} assets written under public/.`);
