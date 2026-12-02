import { describe, expect, it } from 'vitest';
import { smoothPath, trackStats } from '../../src/rec/trackStats';

describe('trackStats', () => {
  it('empty track', () => {
    expect(trackStats([])).toMatchObject({ points: 0, lengthM: 0, durationMs: 0, minEle: null });
  });

  it('length, moving time excludes long gaps', () => {
    const s = trackStats([
      { lat: 44, lon: 17, t: 0 },
      { lat: 44.001, lon: 17, t: 10_000 },
      { lat: 44.002, lon: 17, t: 200_000 }, // 190 s gap: not moving time
    ]);
    expect(s.lengthM).toBeCloseTo(222.4, 0);
    expect(s.durationMs).toBe(200_000);
    expect(s.movingMs).toBe(10_000);
  });

  it('elevation gain ignores sub-hysteresis noise', () => {
    const ele = [100, 102, 99, 101, 110, 108, 120, 100];
    const s = trackStats(ele.map((e, i) => ({ lat: 44, lon: 17, t: i * 1000, ele: e })));
    expect(s.ascentM).toBe(20); // 100→110→120
    expect(s.descentM).toBe(20); // 120→100
    expect(s.minEle).toBe(99);
    expect(s.maxEle).toBe(120);
  });

  it('smoothing keeps endpoints and damps a zig-zag', () => {
    const pts = [0, 1, 0, 1, 0, 1, 0].map((z, i) => ({ lat: 44 + i * 0.001, lon: 17 + z * 0.0005, t: i, acc: 5 }));
    const out = smoothPath(pts);
    expect(out[0]).toEqual(pts[0]);
    expect(out[6]).toEqual(pts[6]);
    expect(Math.abs(out[3]!.lon - 17.00025)).toBeLessThan(0.0002);
    expect(pts[3]!.lon).toBe(17.0005); // input untouched
  });
});
