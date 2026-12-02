import type { AppDatabase } from '../core/storage/db';
import type { Track, TrackPoint } from '../core/storage/schema';
import type { Fix } from '../core/platform/location';

export const newId = (): string => crypto.randomUUID();

export async function createTrack(db: AppDatabase, name: string, now = Date.now()): Promise<Track> {
  const track: Track = { id: newId(), name, createdAt: now, updatedAt: now, journalSeq: 0 };
  await db.add('tracks', track);
  return track;
}

/**
 * Writes the point and bumps track.updatedAt/journalSeq atomically, so a crash never leaves them
 * out of sync. Returns false if a point with this seq already exists (idempotent replay).
 */
export async function appendFix(db: AppDatabase, trackId: string, fix: Fix, seq?: number): Promise<boolean> {
  const tx = db.transaction(['tracks', 'trackPoints'], 'readwrite');
  const done = tx.done.catch(() => undefined);
  const tracks = tx.objectStore('tracks');
  const points = tx.objectStore('trackPoints');
  const track = await tracks.get(trackId);
  if (!track) {
    tx.abort();
    await done;
    throw new Error(`Unknown track ${trackId}`);
  }
  if (seq !== undefined && (await points.index('byTrackSeq').count([trackId, seq])) > 0) {
    await done;
    return false;
  }
  const point: TrackPoint = {
    trackId,
    t: fix.t,
    lat: fix.lat,
    lon: fix.lon,
    ...(fix.acc !== undefined ? { acc: fix.acc } : {}),
    ...(fix.ele !== undefined ? { ele: fix.ele } : {}),
    ...(seq !== undefined ? { seq } : {}),
  };
  await points.add(point);
  await tracks.put({
    ...track,
    updatedAt: Math.max(track.updatedAt, fix.t),
    ...(seq !== undefined ? { journalSeq: Math.max(track.journalSeq ?? 0, seq) } : {}),
  });
  await tx.done;
  return true;
}

export async function getTrackPoints(db: AppDatabase, trackId: string): Promise<readonly TrackPoint[]> {
  const range = IDBKeyRange.bound([trackId, -Infinity], [trackId, Infinity]);
  return db.getAllFromIndex('trackPoints', 'byTrackTime', range);
}

export async function lastTrackPoint(db: AppDatabase, trackId: string): Promise<TrackPoint | null> {
  const range = IDBKeyRange.bound([trackId, -Infinity], [trackId, Infinity]);
  const cursor = await db.transaction('trackPoints').store.index('byTrackTime').openCursor(range, 'prev');
  return cursor?.value ?? null;
}

export async function listTracks(db: AppDatabase): Promise<readonly Track[]> {
  const tracks = await db.getAllFromIndex('tracks', 'byUpdated');
  return tracks.reverse();
}

export async function renameTrack(db: AppDatabase, id: string, name: string): Promise<void> {
  const tx = db.transaction('tracks', 'readwrite');
  const track = await tx.store.get(id);
  if (track) await tx.store.put({ ...track, name });
  await tx.done;
}

export async function deleteTrack(db: AppDatabase, id: string): Promise<void> {
  const tx = db.transaction(['tracks', 'trackPoints'], 'readwrite');
  const range = IDBKeyRange.bound([id, -Infinity], [id, Infinity]);
  let cursor = await tx.objectStore('trackPoints').index('byTrackTime').openCursor(range);
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.objectStore('tracks').delete(id);
  await tx.done;
}
