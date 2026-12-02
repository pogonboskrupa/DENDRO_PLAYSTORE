import type { AppDatabase } from '../core/storage/db';
import type { Track, TrackPoint } from '../core/storage/schema';
import type { Fix } from '../core/platform/location';

export const newId = (): string => crypto.randomUUID();

export async function createTrack(db: AppDatabase, name: string, now = Date.now()): Promise<Track> {
  const track: Track = { id: newId(), name, createdAt: now, updatedAt: now };
  await db.add('tracks', track);
  return track;
}

/** Writes the point and bumps track.updatedAt atomically, so a crash never leaves them out of sync. */
export async function appendFix(db: AppDatabase, trackId: string, fix: Fix): Promise<void> {
  const tx = db.transaction(['tracks', 'trackPoints'], 'readwrite');
  const track = await tx.objectStore('tracks').get(trackId);
  if (!track) {
    tx.abort();
    await tx.done.catch(() => undefined);
    throw new Error(`Unknown track ${trackId}`);
  }
  const point: TrackPoint = { trackId, ...fix };
  await Promise.all([
    tx.objectStore('trackPoints').add(point),
    tx.objectStore('tracks').put({ ...track, updatedAt: Math.max(track.updatedAt, fix.t) }),
    tx.done,
  ]);
}

export async function getTrackPoints(db: AppDatabase, trackId: string): Promise<readonly TrackPoint[]> {
  const range = IDBKeyRange.bound([trackId, -Infinity], [trackId, Infinity]);
  return db.getAllFromIndex('trackPoints', 'byTrackTime', range);
}

export async function listTracks(db: AppDatabase): Promise<readonly Track[]> {
  const tracks = await db.getAllFromIndex('tracks', 'byUpdated');
  return tracks.reverse();
}
