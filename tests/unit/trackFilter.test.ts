import { describe, expect, it } from 'vitest';
import { TrackFilter } from '../../src/rec/trackFilter';

// ~11.1 m per 0.0001° latitude
const at = (i: number, t: number, acc = 5) => ({ lat: 44 + i * 0.0001, lon: 17, t, acc });

describe('TrackFilter', () => {
  it('accepts real movement', () => {
    const f = new TrackFilter();
    expect(f.push(at(0, 0)).accept).toBe(true);
    expect(f.push(at(1, 5000)).accept).toBe(true);
  });

  it('rejects invalid, inaccurate, stale', () => {
    const f = new TrackFilter();
    expect(f.push({ lat: Number.NaN, lon: 1, t: 1 })).toMatchObject({ accept: false, reason: 'invalid' });
    expect(f.push(at(0, 0, 200))).toMatchObject({ accept: false, reason: 'inaccurate' });
    f.push(at(0, 1000));
    expect(f.push(at(5, 1000))).toMatchObject({ accept: false, reason: 'stale' });
  });

  it('rejects a spike implying impossible speed', () => {
    const f = new TrackFilter();
    f.push(at(0, 0));
    // 100 points * 11 m = 1.1 km in 1 s
    expect(f.push(at(100, 1000))).toMatchObject({ accept: false, reason: 'spike' });
    expect(f.push(at(1, 6000)).accept).toBe(true);
  });

  it('drops stationary jitter scaled by accuracy', () => {
    const f = new TrackFilter();
    f.push(at(0, 0));
    expect(f.push({ lat: 44.00001, lon: 17, t: 1000, acc: 5 })).toMatchObject({ reason: 'jitter' });
    // 11 m step but 30 m accuracy → still inside the noise
    expect(f.push(at(1, 2000, 30))).toMatchObject({ reason: 'jitter' });
  });

  it('pauses after no movement and reports resume', () => {
    const f = new TrackFilter();
    f.push(at(0, 0));
    expect(f.push({ lat: 44, lon: 17, t: 30_000, acc: 5 })).toMatchObject({ paused: false });
    expect(f.push({ lat: 44, lon: 17, t: 61_000, acc: 5 })).toMatchObject({ paused: true });
    expect(f.isPaused).toBe(true);
    expect(f.push(at(2, 70_000))).toEqual({ accept: true, resumed: true });
    expect(f.isPaused).toBe(false);
  });

  it('seed continues from a recovered point', () => {
    const f = new TrackFilter();
    f.seed(at(0, 10_000));
    expect(f.push(at(0, 9000))).toMatchObject({ reason: 'stale' });
  });
});
