import { describe, expect, it } from 'vitest';
import { DemSampler, decodeTerrarium, hornSlopeAspect, metresPerPixel, project, TILE_SIZE } from '../../src/map/dem';
import { escapeHtml, guessKind, toOfflineMap, tileUrlTemplate } from '../../src/map/offlineMaps';

const encode = (ele: number): [number, number, number] => {
  const v = ele + 32768;
  return [Math.floor(v / 256), Math.floor(v) % 256, Math.round((v - Math.floor(v)) * 256)];
};

describe('terrarium', () => {
  it('decodes', () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(...encode(1234.5))).toBeCloseTo(1234.5, 2);
    expect(decodeTerrarium(...encode(-12))).toBe(-12);
  });
});

describe('projection', () => {
  it('maps lon/lat to global pixels', () => {
    expect(project({ lat: 0, lon: 0 }, 0)).toEqual({ x: 128, y: 128 });
    expect(project({ lat: 0, lon: -180 }, 1).x).toBe(0);
  });
  it('metres per pixel ≈ 2.4 m at z15 near 44°N', () => {
    expect(metresPerPixel(44, 15)).toBeCloseTo(3.44, 1);
  });
});

describe('Horn slope/aspect', () => {
  it('flat', () => expect(hornSlopeAspect([5, 5, 5, 5, 5, 5, 5, 5, 5], 10)).toEqual({ slopeDeg: 0, aspectDeg: null }));
  it('45° slope facing east (rising to the west)', () => {
    const w = [20, 10, 0, 20, 10, 0, 20, 10, 0];
    const r = hornSlopeAspect(w, 10);
    expect(r.slopeDeg).toBeCloseTo(45);
    expect(r.aspectDeg).toBeCloseTo(90);
  });
  it('facing north (rising to the south)', () => {
    expect(hornSlopeAspect([0, 0, 0, 10, 10, 10, 20, 20, 20], 10).aspectDeg).toBeCloseTo(0);
  });
});

describe('DemSampler', () => {
  // Synthetic DEM: elevation grows 1 m per global pixel eastwards.
  const zoom = 10;
  const loader = async (_z: number, tx: number, _ty: number) => {
    const t = new Float32Array(TILE_SIZE * TILE_SIZE);
    for (let i = 0; i < t.length; i++) t[i] = tx * TILE_SIZE + (i % TILE_SIZE) + 0.5;
    return t;
  };

  it('interpolates elevation and reuses cached tiles', async () => {
    let loads = 0;
    const s = new DemSampler(async (...a) => (loads++, loader(...a)), zoom);
    const p = { lat: 44.5, lon: 17.2 };
    expect(await s.elevation(p)).toBeCloseTo(project(p, zoom).x, 3);
    await s.elevation({ lat: 44.5001, lon: 17.2001 });
    expect(loads).toBeLessThanOrEqual(4);
  });

  it('returns null outside the DEM', async () => {
    expect(await new DemSampler(async () => null, zoom).elevation({ lat: 44, lon: 17 })).toBeNull();
  });

  it('slope matches the synthetic gradient', async () => {
    const s = new DemSampler(loader, zoom);
    const p = { lat: 44.5, lon: 17.2 };
    const r = await s.slopeAspect(p);
    expect(r!.slopeDeg).toBeCloseTo((Math.atan(1 / metresPerPixel(44.5, zoom)) * 180) / Math.PI, 1);
    expect(r!.aspectDeg).toBeCloseTo(270); // downslope to the west
  });

  it('profile samples along the line with cumulative distance', async () => {
    const s = new DemSampler(loader, zoom);
    const prof = await s.profile([{ lat: 44.5, lon: 17.2 }, { lat: 44.5, lon: 17.3 }], 500);
    expect(prof[0]!.d).toBe(0);
    expect(prof.at(-1)!.d).toBeCloseTo(7_930, -2);
    expect(prof.at(-1)!.ele!).toBeGreaterThan(prof[0]!.ele!);
  });
});

describe('offline map registry helpers', () => {
  const info = { id: 'x', fileName: 'BiH_topo.mbtiles', format: 'mbtiles' as const, minZoom: 8, maxZoom: 15, sizeBytes: 10 };
  it('guesses DEM by metadata or name', () => {
    expect(guessKind(info)).toBe('raster');
    expect(guessKind({ ...info, encoding: 'terrarium' })).toBe('dem');
    expect(guessKind({ ...info, fileName: 'bih-dem-z12.mbtiles' })).toBe('dem');
  });
  it('escapes attribution HTML', () => {
    expect(escapeHtml('<img src=x onerror=alert(1)>&')).toBe('&lt;img src=x onerror=alert(1)&gt;&amp;');
  });
  it('builds registry record and URL', () => {
    expect(toOfflineMap(info, 5)).toMatchObject({ name: 'BiH_topo', kind: 'raster', createdAt: 5, attribution: '' });
    expect(tileUrlTemplate('abc', 'https://localhost')).toBe('https://localhost/_offline_tiles/abc/{z}/{x}/{y}');
  });
});
