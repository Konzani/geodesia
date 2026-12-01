import { describe, expect, it } from 'vitest';
import {
  chooseDemZoom,
  lonLatToTilePixel,
  lonLatToWorldPixel,
  resolutionAtZoom,
  terrariumToElevation,
} from '../dem';

describe('terrarium decoding', () => {
  it('decodes the documented reference values', () => {
    // Sea level is encoded as (128, 0, 0): 128·256 + 0 + 0 − 32768 = 0 m.
    expect(terrariumToElevation(128, 0, 0)).toBe(0);
    // 1000 m → 32768 + 1000 = 33768 → R 131, G 232, B 0 (33768 = 131·256 + 232).
    expect(terrariumToElevation(131, 232, 0)).toBe(1000);
    // Fractional metres ride in the blue channel.
    expect(terrariumToElevation(131, 232, 128)).toBeCloseTo(1000.5, 6);
    // Below sea level (Dead Sea shore ≈ −430 m).
    expect(terrariumToElevation(126, 0, 0)).toBe(-512);
  });
});

describe('web mercator tile maths', () => {
  it('puts the equator/prime meridian at the centre of the world', () => {
    const world = lonLatToWorldPixel(0, 0, 1);
    expect(world.x).toBeCloseTo(256, 6);
    expect(world.y).toBeCloseTo(256, 6);
    const tile = lonLatToTilePixel(0, 0, 1);
    expect(tile).toEqual({ x: 1, y: 1, px: 0, py: 0 });
  });

  it('reaches the tile corners at the poles and antimeridian', () => {
    expect(lonLatToTilePixel(85.05112878, -180, 1)).toMatchObject({ x: 0, y: 0 });
    expect(lonLatToTilePixel(-85.05112878, 179.999, 2)).toMatchObject({ x: 3, y: 3 });
  });

  it('derives the expected ground resolution', () => {
    // At the equator a z0 tile is the whole 40 075 km circumference over 256 px.
    expect(resolutionAtZoom(0, 0)).toBeCloseTo(40075016.686 / 256, 3);
    // Each zoom halves it.
    expect(resolutionAtZoom(0, 1)).toBeCloseTo(resolutionAtZoom(0, 0) / 2, 6);
    // ~9.5 m/px at z14 on the equator, which is the SRTM sweet spot.
    expect(resolutionAtZoom(0, 14)).toBeCloseTo(9.55, 1);
  });

  it('picks a 10 m zoom for a field-scale line', () => {
    const points = [
      { lat: 0.4519, lon: 35.94 },
      { lat: 0.4249, lon: 35.94 },
      { lat: -0.7167, lon: 36.43 },
    ];
    const zoom = chooseDemZoom(points);
    expect(zoom).toBeGreaterThanOrEqual(12);
    expect(zoom).toBeLessThanOrEqual(15);
    expect(resolutionAtZoom(0.45, zoom)).toBeLessThanOrEqual(10.0001);
    // One zoom shallower would be too coarse for the 10 m target.
    if (zoom > 12) expect(resolutionAtZoom(0.45, zoom - 1)).toBeGreaterThan(10);
  });
});
