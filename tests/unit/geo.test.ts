import { describe, expect, it } from 'vitest';
import { bearingDeg, distanceM, formatArea, formatDistance, pathLengthM, polygonAreaM2, slopeDegrees, slopePercent } from '../../src/geo/geo';

describe('geo', () => {
  it('distance of 1° latitude ≈ 111.2 km', () => {
    expect(distanceM({ lat: 44, lon: 17 }, { lat: 45, lon: 17 })).toBeCloseTo(111_195, -1);
  });

  it('path length sums segments', () => {
    const a = { lat: 44, lon: 17 };
    const b = { lat: 44.001, lon: 17 };
    expect(pathLengthM([a, b, a])).toBeCloseTo(2 * distanceM(a, b), 6);
    expect(pathLengthM([a])).toBe(0);
  });

  it('area of a ~100 m square ≈ 1 ha regardless of orientation or closure', () => {
    const dLat = 100 / 111_195;
    const dLon = dLat / Math.cos((44 * Math.PI) / 180);
    const sq = [
      { lat: 44, lon: 17 },
      { lat: 44, lon: 17 + dLon },
      { lat: 44 + dLat, lon: 17 + dLon },
      { lat: 44 + dLat, lon: 17 },
    ];
    expect(polygonAreaM2(sq)).toBeCloseTo(10_000, -1);
    expect(polygonAreaM2([...sq].reverse())).toBeCloseTo(10_000, -1);
    expect(polygonAreaM2([...sq, sq[0]!])).toBeCloseTo(10_000, -1);
    expect(polygonAreaM2(sq.slice(0, 2))).toBe(0);
  });

  it('slope', () => {
    expect(slopePercent(100, 10)).toBe(10);
    expect(slopeDegrees(100, 100)).toBeCloseTo(45);
    expect(slopePercent(0, 5)).toBe(0);
  });

  it('bearing north and east', () => {
    expect(bearingDeg({ lat: 44, lon: 17 }, { lat: 45, lon: 17 })).toBeCloseTo(0);
    expect(bearingDeg({ lat: 0, lon: 17 }, { lat: 0, lon: 18 })).toBeCloseTo(90);
  });

  it('formats', () => {
    expect(formatDistance(523.4)).toBe('523 m');
    expect(formatDistance(1534)).toBe('1.53 km');
    expect(formatArea(512)).toBe('512 m²');
    expect(formatArea(25_000)).toBe('2.50 ha');
    expect(formatArea(2_779_960_000)).toBe('2780.0 km²');
  });
});
