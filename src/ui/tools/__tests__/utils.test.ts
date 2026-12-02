import { describe, expect, it } from 'vitest';
import { fillMissingElevations } from '../utils';

describe('fillMissingElevations', () => {
  it('never overwrites known samples (regression: profiles were flattened to the last station)', () => {
    const input = [1668, 1676, 1898];
    const result = fillMissingElevations(input);
    expect(result.values).toEqual([1668, 1676, 1898]);
    expect(result.filled).toBe(0);
  });

  it('keeps a full varying series intact', () => {
    const input = [1668, 1676, 1679, 1710, 1897, 1898];
    expect(fillMissingElevations(input).values).toEqual(input);
  });

  it('holds the first known height back to the start and the last forward to the end', () => {
    const result = fillMissingElevations([null, null, 1200, 1250, null, null]);
    expect(result.values).toEqual([1200, 1200, 1200, 1250, 1250, 1250]);
    expect(result.filled).toBe(4);
  });

  it('interpolates interior gaps linearly between known neighbours', () => {
    const result = fillMissingElevations([1000, null, null, 1300, null, 1400]);
    expect(result.values[0]).toBe(1000);
    expect(result.values[1]).toBeCloseTo(1100, 6);
    expect(result.values[2]).toBeCloseTo(1200, 6);
    expect(result.values[3]).toBe(1300);
    expect(result.values[4]).toBeCloseTo(1350, 6);
    expect(result.values[5]).toBe(1400);
    expect(result.filled).toBe(3);
  });

  it('throws when every sample is missing', () => {
    expect(() => fillMissingElevations([null, null])).toThrow(/No elevation samples/);
  });

  it('handles a single known sample anywhere in the line', () => {
    const result = fillMissingElevations([null, 900, null]);
    expect(result.values).toEqual([900, 900, 900]);
    expect(result.filled).toBe(2);
  });
});
