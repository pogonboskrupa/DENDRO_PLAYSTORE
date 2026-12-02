import { describe, expect, it } from 'vitest';
import { checkTileUrl, newOnlineMap } from '../../src/map/basemaps';

describe('checkTileUrl', () => {
  it('accepts common XYZ templates', () => {
    expect(checkTileUrl(' https://tiles.example.com/{z}/{x}/{y}.png ')).toEqual({ ok: true, template: 'https://tiles.example.com/{z}/{x}/{y}.png' });
    expect(checkTileUrl('https://{s}.example.org/layer?x={x}&y={y}&z={z}').ok).toBe(true);
    expect(checkTileUrl('https://example.org/tms/{z}/{x}/{-y}.jpg').ok).toBe(true);
  });
  it('rejects http, missing placeholders, local hosts', () => {
    expect(checkTileUrl('http://example.com/{z}/{x}/{y}.png')).toEqual({ ok: false, reason: 'https' });
    expect(checkTileUrl('https://example.com/{z}/{x}.png')).toEqual({ ok: false, reason: 'placeholders' });
    expect(checkTileUrl('https://localhost/_offline_tiles/{z}/{x}/{y}')).toEqual({ ok: false, reason: 'host' });
    expect(checkTileUrl('https://192.168.1.1/{z}/{x}/{y}')).toEqual({ ok: false, reason: 'host' });
    expect(checkTileUrl('javascript:alert(1)//{z}{x}{y}')).toEqual({ ok: false, reason: 'https' });
  });
  it('builds a record with host attribution and clamped zoom', () => {
    expect(newOnlineMap('a', '  ', 'https://tiles.example.com/{z}/{x}/{y}', 40, 1)).toEqual({
      id: 'a', name: 'tiles.example.com', urlTemplate: 'https://tiles.example.com/{z}/{x}/{y}', maxZoom: 22, attribution: 'tiles.example.com', createdAt: 1,
    });
  });
});

import { DEFAULT_BASEMAP_ID, resolveBase } from '../../src/map/basemaps';

describe('resolveBase', () => {
  const online = [{ id: 'o1', name: 'Sat', urlTemplate: 'https://t.example.com/{z}/{x}/{y}', maxZoom: 19, attribution: 't.example.com', createdAt: 1 }];
  const offline = [
    { id: 'r1', name: 'Topo', format: 'mbtiles' as const, kind: 'raster' as const, minZoom: 8, maxZoom: 15, attribution: '', createdAt: 1, sizeBytes: 1 },
    { id: 'd1', name: 'DEM', format: 'mbtiles' as const, kind: 'dem' as const, minZoom: 8, maxZoom: 12, attribution: '', createdAt: 1, sizeBytes: 1 },
  ];
  it('defaults to OpenTopoMap when never chosen or stale', () => {
    expect(resolveBase(undefined, online, offline)).toMatchObject({ kind: 'online', id: DEFAULT_BASEMAP_ID });
    expect(resolveBase('deleted', online, offline)).toMatchObject({ id: DEFAULT_BASEMAP_ID });
  });
  it('honours explicit none, custom online, offline raster; never a DEM', () => {
    expect(resolveBase('', online, offline)).toEqual({ kind: 'none' });
    expect(resolveBase('o1', online, offline)).toMatchObject({ kind: 'online', maxNativeZoom: 19 });
    expect(resolveBase('r1', online, offline)).toMatchObject({ kind: 'offline' });
    expect(resolveBase('d1', online, offline)).toMatchObject({ id: DEFAULT_BASEMAP_ID });
  });
});
