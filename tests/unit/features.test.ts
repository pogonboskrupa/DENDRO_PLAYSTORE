import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { openAppDb } from '../../src/core/storage/db';
import { createMemoryPhotoStore } from '../../src/core/storage/photos';
import { canSave, endToEndSlope, measure, saveMeasurement } from '../../src/features/measure';
import { profileGeometry } from '../../src/features/profile';
import { deleteWaypoint, listWaypoints, removeDroppedPhotos, saveWaypoint } from '../../src/features/waypointRepo';

const P1 = '0b6f6c1e-3c1d-4f7e-9d5a-6c1f2b0c9a11.jpg';
const P2 = '1b6f6c1e-3c1d-4f7e-9d5a-6c1f2b0c9a11.jpg';
let n = 0;

describe('measure', () => {
  const sq = [
    { lat: 44, lon: 17 },
    { lat: 44, lon: 17.001 },
    { lat: 44.001, lon: 17.001 },
  ];
  it('line vs polygon', () => {
    expect(measure('line', sq).areaM2).toBe(0);
    const poly = measure('polygon', sq);
    expect(poly.areaM2).toBeGreaterThan(0);
    expect(poly.perimeterM).toBeGreaterThan(poly.lengthM);
  });
  it('save requires enough points', async () => {
    expect(canSave('polygon', sq.slice(0, 2))).toBe(false);
    const db = await openAppDb(`f-${++n}`);
    await expect(saveMeasurement(db, 'polygon', 'x', sq.slice(0, 2))).rejects.toThrow();
    const m = await saveMeasurement(db, 'polygon', '  Parcela  ', sq, 9);
    expect(await db.get('measurements', m.id)).toMatchObject({ name: 'Parcela', createdAt: 9, kind: 'polygon' });
  });
  it('end-to-end slope', () => {
    expect(endToEndSlope(100, 400, 410)).toBe(10);
    expect(endToEndSlope(100, null, 410)).toBeNull();
  });
});

describe('waypoints', () => {
  it('create, edit keeps id/createdAt, delete removes photos', async () => {
    const db = await openAppDb(`f-${++n}`);
    const photos = createMemoryPhotoStore();
    await photos.save(new Uint8Array(1), P1);
    const wp = await saveWaypoint(db, { lat: 44, lon: 17, name: ' Bukva ', note: '', photos: [P1] }, undefined, 5);
    const edited = await saveWaypoint(db, { lat: 44, lon: 17, name: 'Jela', note: 'n', photos: [P1] }, wp.id, 99);
    expect(edited).toMatchObject({ id: wp.id, createdAt: 5, name: 'Jela' });
    expect(await listWaypoints(db)).toHaveLength(1);
    await deleteWaypoint(db, photos, wp.id);
    expect(await listWaypoints(db)).toHaveLength(0);
    expect(photos.files.size).toBe(0);
  });
  it('removes only dropped photos', async () => {
    const photos = createMemoryPhotoStore();
    await photos.save(new Uint8Array(1), P1);
    await photos.save(new Uint8Array(1), P2);
    await removeDroppedPhotos(photos, [P1, P2], [P2]);
    expect([...photos.files.keys()]).toEqual([P2]);
  });
});

describe('profileGeometry', () => {
  it('scales to the box and breaks on gaps', () => {
    const g = profileGeometry(
      [
        { d: 0, ele: 100 },
        { d: 50, ele: 150 },
        { d: 75, ele: null },
        { d: 100, ele: 100 },
      ],
      200,
      100,
    )!;
    expect(g.path).toBe('M0.0,100.0L100.0,0.0M200.0,100.0');
    expect([g.minEle, g.maxEle, g.totalM]).toEqual([100, 150, 100]);
  });
  it('null when not enough data', () => {
    expect(profileGeometry([{ d: 0, ele: 1 }], 10, 10)).toBeNull();
  });
});
