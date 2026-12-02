import type { AppDatabase } from '../core/storage/db';
import type { PhotoStore } from '../core/storage/photos';
import type { Waypoint } from '../core/storage/schema';
import { newId } from '../rec/trackRepo';

export interface WaypointDraft {
  readonly lat: number;
  readonly lon: number;
  readonly ele?: number;
  readonly name: string;
  readonly note: string;
  readonly photos: readonly string[];
}

export async function saveWaypoint(db: AppDatabase, draft: WaypointDraft, id?: string, now = Date.now()): Promise<Waypoint> {
  const existing = id ? await db.get('waypoints', id) : undefined;
  const wp: Waypoint = {
    id: existing?.id ?? newId(),
    createdAt: existing?.createdAt ?? now,
    lat: draft.lat,
    lon: draft.lon,
    ...(draft.ele !== undefined ? { ele: draft.ele } : {}),
    name: draft.name.trim().slice(0, 500),
    note: draft.note.slice(0, 10_000),
    photos: [...draft.photos],
  };
  await db.put('waypoints', wp);
  return wp;
}

/** Deletes the record first: an orphaned file is harmless, a record pointing at nothing is not. */
export async function deleteWaypoint(db: AppDatabase, photos: PhotoStore, id: string): Promise<void> {
  const wp = await db.get('waypoints', id);
  await db.delete('waypoints', id);
  for (const p of wp?.photos ?? []) await photos.remove(p);
}

export async function listWaypoints(db: AppDatabase): Promise<readonly Waypoint[]> {
  return (await db.getAllFromIndex('waypoints', 'byCreated')).reverse();
}

/** Photos removed in the editor are deleted only after the waypoint save succeeded. */
export async function removeDroppedPhotos(photos: PhotoStore, before: readonly string[], after: readonly string[]): Promise<void> {
  for (const p of before) if (!after.includes(p)) await photos.remove(p);
}
