import { describe, expect, it, vi } from 'vitest';
import { countTiles, latToTileY, lonToTileX, planDownload, tilesIn } from '../../src/map/tileMath';
import { onlineTileTemplate, prefetchTiles } from '../../src/map/onlineCache';

describe('tile math', () => {
  it('converts coordinates (z=12 Sarajevo; reference values from the standard slippy-map formula)', () => {
    expect(lonToTileX(18.4131, 12)).toBe(2257);
    expect(latToTileY(43.8563, 12)).toBe(1491);
    expect(lonToTileX(-180, 3)).toBe(0);
    expect(lonToTileX(179.999, 3)).toBe(7);
  });

  it('counts and enumerates the same tiles', () => {
    const b = { west: 18.3, south: 43.82, east: 18.5, north: 43.9 };
    const n = countTiles(b, 12, 14);
    expect([...tilesIn(b, 12, 14)]).toHaveLength(n);
    expect(new Set([...tilesIn(b, 12, 14)].map((t) => `${t.z}/${t.x}/${t.y}`)).size).toBe(n);
  });

  it('clamps to the world at the edges', () => {
    expect(countTiles({ west: -200, south: -90, east: 200, north: 90 }, 1, 1)).toBe(4);
  });

  it('plans the deepest zoom that fits, or null when even the current zoom is too big', () => {
    const b = { west: 18.3, south: 43.82, east: 18.5, north: 43.9 };
    const plan = planDownload(b, 13, 17, 2500)!;
    expect(plan.zMin).toBe(13);
    expect(plan.zMax).toBeGreaterThanOrEqual(13);
    expect(plan.count).toBeLessThanOrEqual(2500);
    expect(planDownload(b, 13, 17, 5)).toBeNull();
    // never beyond what the source serves
    expect(planDownload(b, 16, 17, 100_000)!.zMax).toBe(17);
    expect(planDownload(b, 20, 17, 100_000)!.zMin).toBe(17);
  });
});

describe('prefetchTiles', () => {
  const tiles = [...tilesIn({ west: 18.3, south: 43.82, east: 18.4, north: 43.9 }, 14, 14)];
  it('has enough tiles for the abort test', () => expect(tiles.length).toBeGreaterThan(10));

  it('requests every tile through the proxy path and reports progress', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', async (u: string) => (urls.push(u), { ok: true, arrayBuffer: async () => new ArrayBuffer(1) }));
    const progress: number[] = [];
    const res = await prefetchTiles('src-1', tiles, tiles.length, new AbortController().signal, (p) => progress.push(p.done), 'https://localhost');
    expect(res).toEqual({ done: tiles.length, failed: 0, total: tiles.length });
    expect(urls[0]).toMatch(/^https:\/\/localhost\/_online_tiles\/src-1\/14\/\d+\/\d+$/);
    expect(progress.at(-1)).toBe(tiles.length);
    vi.unstubAllGlobals();
  });

  it('counts failures and stops when aborted', async () => {
    const ctrl = new AbortController();
    let calls = 0;
    vi.stubGlobal('fetch', async () => {
      calls++;
      if (calls === 2) ctrl.abort();
      return { ok: calls % 2 === 0 ? false : true, arrayBuffer: async () => new ArrayBuffer(1) };
    });
    const res = await prefetchTiles('s', tiles, tiles.length, ctrl.signal, () => undefined, 'https://localhost');
    expect(res.done).toBeLessThan(tiles.length);
    vi.unstubAllGlobals();
  });

  it('falls back to the provider URL until native registration succeeded', () => {
    expect(onlineTileTemplate('x', 'https://t.example.com/{z}/{x}/{y}', 'https://localhost')).toBe('https://t.example.com/{z}/{x}/{y}');
  });
});
