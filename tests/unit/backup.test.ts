import 'fake-indexeddb/auto';
import { strToU8, unzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { openAppDb } from '../../src/core/storage/db';
import { createMemoryPhotoStore } from '../../src/core/storage/photos';
import { backupDue, createBackup, restoreBackup } from '../../src/io/backup';
import { ImportError } from '../../src/io/limits';
import { appendFix, createTrack, getTrackPoints } from '../../src/rec/trackRepo';

let n = 0;
const PHOTO = '0b6f6c1e-3c1d-4f7e-9d5a-6c1f2b0c9a11.jpg';

async function seeded() {
  const db = await openAppDb(`bk-${++n}`);
  const photos = createMemoryPhotoStore();
  const track = await createTrack(db, 'T', 1);
  await appendFix(db, track.id, { lat: 44, lon: 17, t: 10 }, 1);
  await appendFix(db, track.id, { lat: 44.001, lon: 17, t: 20 }, 2);
  await photos.save(new Uint8Array([0xff, 0xd8, 1, 2]), PHOTO);
  await db.put('waypoints', { id: 'w1', lat: 44, lon: 17, name: 'Bukva', note: '', createdAt: 5, photos: [PHOTO] });
  await db.put('measurements', { id: 'm1', kind: 'line', name: 'L', points: [{ lat: 44, lon: 17 }, { lat: 44.1, lon: 17 }], createdAt: 6 });
  await db.put('layers', {
    id: 'l1', name: 'Odsjeci', source: 'geojson', createdAt: 7, visible: true,
    geojson: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'Point', coordinates: [17, 44] }, properties: {} }] },
  });
  await db.put('onlineMaps', { id: 'o1', name: 'Moja', urlTemplate: 'https://t.example.com/{z}/{x}/{y}.png', maxZoom: 19, attribution: 't.example.com', createdAt: 8 });
  return { db, photos, track };
}

describe('backup', () => {
  it('round-trips into an empty install, photos included', async () => {
    const src = await seeded();
    const { bytes, counts } = await createBackup(src.db, src.photos, '0.1.0', 1000);
    expect(counts).toEqual({ tracks: 1, trackPoints: 2, waypoints: 1, measurements: 1, layers: 1, onlineMaps: 1, photos: 1 });

    const db = await openAppDb(`bk-${++n}`);
    const photos = createMemoryPhotoStore();
    expect(await restoreBackup(db, photos, bytes)).toEqual(counts);
    expect(await getTrackPoints(db, src.track.id)).toHaveLength(2);
    expect(await db.get('waypoints', 'w1')).toMatchObject({ photos: [PHOTO] });
    expect(photos.files.get(PHOTO)).toEqual(new Uint8Array([0xff, 0xd8, 1, 2]));
  });

  it('restoring twice does not duplicate track points', async () => {
    const src = await seeded();
    const { bytes } = await createBackup(src.db, src.photos, '0.1.0');
    await restoreBackup(src.db, src.photos, bytes);
    await restoreBackup(src.db, src.photos, bytes);
    expect(await getTrackPoints(src.db, src.track.id)).toHaveLength(2);
  });

  it('rejects a non-backup, a newer schema and invalid records without writing anything', async () => {
    const { db, photos } = await seeded();
    const before = await db.count('waypoints');
    await expect(restoreBackup(db, photos, zipSync({ 'x.json': strToU8('{}') }))).rejects.toThrow(/manifest/);

    const manifest = { format: 'bih-sumar-backup', formatVersion: 1, schemaVersion: 99, createdAt: 1, appVersion: 'x' };
    await expect(restoreBackup(db, photos, zipSync({ 'manifest.json': strToU8(JSON.stringify(manifest)) }))).rejects.toThrow(/newer/);

    const ok = { ...manifest, schemaVersion: 3 };
    const bad = zipSync({
      'manifest.json': strToU8(JSON.stringify(ok)),
      'waypoints.json': strToU8(JSON.stringify([{ id: 'new', lat: 44, lon: 17, name: 'a', note: '', createdAt: 1 }])),
      'tracks.json': strToU8(JSON.stringify([{ id: '../evil', name: 'x', createdAt: 1, updatedAt: 1 }])),
    });
    await expect(restoreBackup(db, photos, bad)).rejects.toBeInstanceOf(ImportError);
    expect(await db.count('waypoints')).toBe(before);
  });

  it('ignores photo files with unsafe names and drops dangling photo refs', async () => {
    const { db } = await seeded();
    const photos = createMemoryPhotoStore();
    const manifest = { format: 'bih-sumar-backup', formatVersion: 1, schemaVersion: 2, createdAt: 1, appVersion: 'x' };
    const zip = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'photos/../../shared_prefs.jpg': new Uint8Array(1),
      'waypoints.json': strToU8(JSON.stringify([{ id: 'w2', lat: 1, lon: 1, name: 'a', note: '', createdAt: 1, photos: [PHOTO] }])),
    });
    await restoreBackup(db, photos, zip);
    expect(photos.files.size).toBe(0);
    expect(await db.get('waypoints', 'w2')).toMatchObject({ photos: [] });
  });

  it('backup contains no derived DB keys and stores photos uncompressed', async () => {
    const src = await seeded();
    const files = unzipSync((await createBackup(src.db, src.photos, '0.1.0')).bytes);
    expect(Object.keys(files).sort()).toEqual(
      ['layers.json', 'manifest.json', 'measurements.json', 'onlineMaps.json', `photos/${PHOTO}`, 'trackPoints.json', 'tracks.json', 'waypoints.json'].sort(),
    );
  });

  it('backupDue', () => {
    const day = 86_400_000;
    expect(backupDue(null, 0, false)).toBe(false);
    expect(backupDue(null, 0, true)).toBe(true);
    expect(backupDue(0, 29 * day, true)).toBe(false);
    expect(backupDue(0, 31 * day, true)).toBe(true);
  });
});
