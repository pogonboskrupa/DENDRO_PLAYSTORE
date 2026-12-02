import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { openAppDb } from '../../src/core/storage/db';
import { migrations, pendingMigrations, SCHEMA_VERSION } from '../../src/core/storage/migrations';
import { appendFix, createTrack, getTrackPoints, listTracks } from '../../src/rec/trackRepo';

let n = 0;
const freshDb = () => openAppDb(`test-${++n}-${Date.now()}`);

describe('migrations', () => {
  it('schema version equals migration count', () => {
    expect(SCHEMA_VERSION).toBe(migrations.length);
  });

  it('selects only the steps between versions, in order', () => {
    const steps = [() => undefined, () => undefined, () => undefined];
    expect(pendingMigrations(0, 3, steps)).toEqual(steps);
    expect(pendingMigrations(1, 3, steps)).toEqual(steps.slice(1));
    expect(pendingMigrations(3, 3, steps)).toEqual([]);
  });

  it('refuses a target version with no migration', () => {
    expect(() => pendingMigrations(0, 2, [() => undefined])).toThrow(RangeError);
  });

  it('creates all stores', async () => {
    const db = await freshDb();
    expect([...db.objectStoreNames].sort()).toEqual(['layers', 'maps', 'measurements', 'meta', 'onlineMaps', 'trackPoints', 'tracks', 'waypoints']);
    db.close();
  });
});

describe('trackRepo', () => {
  it('stores points per track in time order and bumps updatedAt', async () => {
    const db = await freshDb();
    const a = await createTrack(db, 'A', 1000);
    const b = await createTrack(db, 'B', 1000);
    await appendFix(db, a.id, { lat: 44.5, lon: 16.5, t: 3000 });
    await appendFix(db, a.id, { lat: 44.6, lon: 16.6, t: 2000 });
    await appendFix(db, b.id, { lat: 1, lon: 1, t: 2500 });

    const pts = await getTrackPoints(db, a.id);
    expect(pts.map((p) => p.t)).toEqual([2000, 3000]);
    expect((await db.get('tracks', a.id))?.updatedAt).toBe(3000);
    expect((await listTracks(db)).map((t) => t.name)).toEqual(['A', 'B']);
    db.close();
  });

  it('rejects points for an unknown track without writing', async () => {
    const db = await freshDb();
    await expect(appendFix(db, 'missing', { lat: 0, lon: 0, t: 1 })).rejects.toThrow('Unknown track');
    expect(await db.count('trackPoints')).toBe(0);
    db.close();
  });
});

describe('migration v1 → v2', () => {
  it('keeps existing data and adds the seq index', async () => {
    const name = `mig-${Date.now()}`;
    const v1 = await openAppDb(name, migrations.slice(0, 1));
    await v1.add('tracks', { id: 'a', name: 'old', createdAt: 1, updatedAt: 1 });
    await v1.add('trackPoints', { trackId: 'a', t: 1, lat: 44, lon: 17 });
    v1.close();

    const v2 = await openAppDb(name);
    expect(v2.version).toBe(3);
    expect(await v2.get('tracks', 'a')).toMatchObject({ name: 'old' });
    expect(await v2.count('trackPoints')).toBe(1);
    expect([...v2.objectStoreNames]).toEqual(expect.arrayContaining(['measurements', 'layers', 'maps']));
    await appendFix(v2, 'a', { lat: 44.1, lon: 17, t: 2 }, 1);
    expect(await appendFix(v2, 'a', { lat: 44.2, lon: 17, t: 3 }, 1)).toBe(false);
    v2.close();
  });
});
