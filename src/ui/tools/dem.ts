/**
 * ALETHEVIS — client-side DEM sampler.
 *
 * Why this exists: the JSON elevation services the instrument used to rely on
 * are built from Copernicus GLO-90 — a 90 m grid. On a 3 km line down a river
 * valley that grid reports nearly one height, so a profile can read "flat" even
 * where the imagery clearly shows a valley. This module reads the **terrarium**
 * terrain tiles (Mapzen/AWS elevation-tiles-prod, SRTM-derived, ~30 m) directly
 * in the browser, decodes the RGB-encoded heights and bilinearly samples them,
 * which is roughly three times finer and shows valley walls and river terraces.
 *
 * Everything here runs in the tab: the tiles are plain PNGs requested with CORS,
 * decoded through `createImageBitmap` (falling back to an `<img>`), and cached in
 * a small bounded map. No key, no server of ours, no upload.
 *
 * The pure parts (encoding, projection, zoom choice) are exported separately so
 * they can be unit-tested without a DOM.
 */
import type { LatLon } from '../../math/types';

/** Terrarium PNG tiles: elevation = R·256 + G + B/256 − 32768 metres. */
export const DEM_TILE_URL =
  'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';

/** Endpoint label used in reports and status lines (no template placeholders). */
export const DEM_SOURCE_LABEL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium';

/** Equatorial circumference of the WGS 84 ellipsoid, used for resolution maths. */
const EARTH_CIRCUMFERENCE_M = 40_075_016.686;
const TILE_SIZE = 256;
const MIN_ZOOM = 12;
const MAX_ZOOM = 15;
/** Aim for ~10 m per pixel: fine enough for field-scale relief, light on tiles. */
const TARGET_RESOLUTION_M = 10;
const TILE_CACHE_LIMIT = 48;

export interface DemOptions {
  zoom?: number;
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number) => void;
}

export interface DemResult {
  /** One entry per requested point; `null` where the tile could not be read. */
  elevations: Array<number | null>;
  /** Zoom level actually sampled. */
  zoom: number;
  /** Ground resolution of that zoom at the line's latitude, in metres/pixel. */
  resolutionM: number;
  /** Number of tiles used. */
  tiles: number;
  /** Number of tiles that failed to load or decode. */
  failedTiles: number;
}

/* ------------------------------------------------------------------- maths */

/** Decode one terrarium pixel to metres above the ellipsoid. */
export function terrariumToElevation(r: number, g: number, b: number): number {
  return r * 256 + g + b / 256 - 32768;
}

/** Fractional pixel position of a WGS 84 point on the whole world at `zoom`. */
export function lonLatToWorldPixel(
  lat: number,
  lon: number,
  zoom: number,
): { x: number; y: number } {
  const scale = TILE_SIZE * 2 ** zoom;
  const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
  const sinLat = Math.sin((clampedLat * Math.PI) / 180);
  const x = ((lon + 180) / 360) * scale;
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * Math.PI)) * scale;
  return { x, y };
}

/** Tile number plus in-tile pixel position for a point. */
export function lonLatToTilePixel(
  lat: number,
  lon: number,
  zoom: number,
): { x: number; y: number; px: number; py: number } {
  const world = lonLatToWorldPixel(lat, lon, zoom);
  const tileX = Math.floor(world.x / TILE_SIZE);
  const tileY = Math.floor(world.y / TILE_SIZE);
  const maxTile = 2 ** zoom - 1;
  return {
    x: Math.max(0, Math.min(maxTile, tileX)),
    y: Math.max(0, Math.min(maxTile, tileY)),
    px: world.x - tileX * TILE_SIZE,
    py: world.y - tileY * TILE_SIZE,
  };
}

/** Ground resolution (metres per pixel) of a zoom level at a latitude. */
export function resolutionAtZoom(lat: number, zoom: number): number {
  const cos = Math.cos((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return (EARTH_CIRCUMFERENCE_M * cos) / (TILE_SIZE * 2 ** zoom);
}

/**
 * Pick the lowest zoom whose ground resolution is at least as fine as the
 * target, clamped to the range the tile service renders well. Sampling above
 * ~z15 mostly interpolates SRTM, so the cap is about data quality, not traffic.
 */
export function chooseDemZoom(points: ReadonlyArray<LatLon>, targetResolutionM = TARGET_RESOLUTION_M): number {
  if (points.length === 0) return MIN_ZOOM;
  const meanLat = points.reduce((sum, point) => sum + point.lat, 0) / points.length;
  let zoom = MIN_ZOOM;
  while (zoom < MAX_ZOOM && resolutionAtZoom(meanLat, zoom) > targetResolutionM) {
    zoom += 1;
  }
  return zoom;
}

/* ---------------------------------------------------------------- decoding */

interface TilePixels {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const tileCache = new Map<string, Promise<TilePixels | null>>();

function tileUrl(zoom: number, x: number, y: number): string {
  return DEM_TILE_URL.replace('{z}', String(zoom)).replace('{x}', String(x)).replace('{y}', String(y));
}

function toPixels(source: CanvasImageSource, width: number, height: number): TilePixels | null {
  try {
    const canvas =
      typeof OffscreenCanvas !== 'undefined'
        ? new OffscreenCanvas(width, height)
        : typeof document !== 'undefined'
          ? Object.assign(document.createElement('canvas'), { width, height })
          : null;
    if (!canvas) return null;
    const context = (canvas as HTMLCanvasElement).getContext?.('2d') ?? null;
    const ctx =
      context ??
      ((canvas as unknown as OffscreenCanvas).getContext('2d') as OffscreenCanvasRenderingContext2D | null);
    if (!ctx) return null;
    ctx.drawImage(source, 0, 0);
    const image = ctx.getImageData(0, 0, width, height);
    return { data: image.data, width: image.width, height: image.height };
  } catch {
    return null;
  }
}

async function decodeTile(blob: Blob): Promise<TilePixels | null> {
  try {
    if (typeof createImageBitmap === 'function') {
      const bitmap = await createImageBitmap(blob);
      const pixels = toPixels(bitmap, bitmap.width, bitmap.height);
      bitmap.close?.();
      return pixels;
    }
    if (typeof document !== 'undefined') {
      const url = URL.createObjectURL(blob);
      try {
        const image = new Image();
        image.crossOrigin = 'anonymous';
        image.decoding = 'async';
        await new Promise<void>((resolve, reject) => {
          image.onload = () => resolve();
          image.onerror = () => reject(new Error('DEM tile could not be drawn.'));
          image.src = url;
        });
        return toPixels(image, image.width, image.height);
      } finally {
        URL.revokeObjectURL(url);
      }
    }
    return null;
  } catch {
    return null;
  }
}

function loadTile(zoom: number, x: number, y: number, signal?: AbortSignal): Promise<TilePixels | null> {
  const key = `${zoom}/${x}/${y}`;
  const cached = tileCache.get(key);
  if (cached) return cached;
  const promise = (async () => {
    try {
      const response = await fetch(tileUrl(zoom, x, y), {
        signal,
        mode: 'cors',
        cache: 'force-cache',
        headers: { Accept: 'image/png,image/*' },
      });
      if (!response.ok) return null;
      return await decodeTile(await response.blob());
    } catch {
      return null;
    }
  })();
  tileCache.set(key, promise);
  // Bounded cache: forget the oldest entry once the limit is passed.
  if (tileCache.size > TILE_CACHE_LIMIT) {
    const oldest = tileCache.keys().next();
    if (!oldest.done) tileCache.delete(oldest.value);
  }
  return promise;
}

function samplePixel(tile: TilePixels, px: number, py: number): number {
  const x = Math.max(0, Math.min(tile.width - 1, Math.round(px)));
  const y = Math.max(0, Math.min(tile.height - 1, Math.round(py)));
  const index = (y * tile.width + x) * 4;
  const r = tile.data[index] ?? 0;
  const g = tile.data[index + 1] ?? 0;
  const b = tile.data[index + 2] ?? 0;
  return terrariumToElevation(r, g, b);
}

/** Bilinear height at a fractional world-pixel position. */
async function samplePoint(
  lat: number,
  lon: number,
  zoom: number,
  signal: AbortSignal | undefined,
  stats: { tiles: number; failedTiles: number },
): Promise<number | null> {
  const world = lonLatToWorldPixel(lat, lon, zoom);
  const x0 = Math.floor(world.x);
  const y0 = Math.floor(world.y);
  const fx = world.x - x0;
  const fy = world.y - y0;

  const corners: Array<{ x: number; y: number; wx: number }> = [
    { x: x0, y: y0, wx: (1 - fx) * (1 - fy) },
    { x: x0 + 1, y: y0, wx: fx * (1 - fy) },
    { x: x0, y: y0 + 1, wx: (1 - fx) * fy },
    { x: x0 + 1, y: y0 + 1, wx: fx * fy },
  ];

  let sum = 0;
  let weightSum = 0;
  for (const corner of corners) {
    const tileX = Math.floor(corner.x / TILE_SIZE);
    const tileY = Math.floor(corner.y / TILE_SIZE);
    const tile = await loadTile(zoom, tileX, tileY, signal);
    if (!tile) {
      stats.failedTiles += 1;
      continue;
    }
    stats.tiles += 1;
    const value = samplePixel(tile, corner.x - tileX * TILE_SIZE, corner.y - tileY * TILE_SIZE);
    sum += value * corner.wx;
    weightSum += corner.wx;
  }
  return weightSum > 0 ? sum / weightSum : null;
}

/**
 * Sample elevations for a path from the terrarium DEM. Resolves with one entry
 * per point (`null` where the DEM could not be read) plus the zoom/resolution
 * actually used, so the instrument can state its data source honestly.
 */
export async function fetchDemElevations(
  points: ReadonlyArray<LatLon>,
  options: DemOptions = {},
): Promise<DemResult> {
  const { signal, onProgress } = options;
  if (points.length === 0) {
    return { elevations: [], zoom: MIN_ZOOM, resolutionM: 0, tiles: 0, failedTiles: 0 };
  }

  const zoom = options.zoom ?? chooseDemZoom(points);
  const meanLat = points.reduce((sum, point) => sum + point.lat, 0) / points.length;
  const resolutionM = resolutionAtZoom(meanLat, zoom);
  const stats = { tiles: 0, failedTiles: 0 };
  const elevations: Array<number | null> = [];

  for (let index = 0; index < points.length; index += 1) {
    if (signal?.aborted) break;
    const point = points[index];
    elevations.push(await samplePoint(point.lat, point.lon, zoom, signal, stats));
    onProgress?.(index + 1, points.length);
  }

  return { elevations, zoom, resolutionM, tiles: stats.tiles, failedTiles: stats.failedTiles };
}
