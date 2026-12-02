import { strFromU8, strToU8, zipSync, type Zippable } from 'fflate';
import { z } from 'zod';
import type { AppDatabase } from '../core/storage/db';
import { SCHEMA_VERSION } from '../core/storage/migrations';
import { isPhotoName, type PhotoStore } from '../core/storage/photos';
import type { ImportedLayer, Measurement, OnlineMap, Track, TrackPoint, Waypoint } from '../core/storage/schema';
import { layerSchema, measurementSchema, onlineMapSchema, trackPointSchema, trackSchema, waypointSchema } from '../core/storage/validate';
import { safeUnzip } from './kml';
import { ImportError } from './limits';

export const BACKUP_FORMAT = 'bih-sumar-backup';
const FORMAT_VERSION = 1;

const manifestSchema = z.object({
  format: z.literal(BACKUP_FORMAT),
  formatVersion: z.literal(FORMAT_VERSION),
  schemaVersion: z.number().int().positive(),
  createdAt: z.number().int(),
  appVersion: z.string().max(50),
});
export type BackupManifest = z.infer<typeof manifestSchema>;

export interface BackupCounts {
  readonly tracks: number;
  readonly trackPoints: number;
  readonly waypoints: number;
  readonly measurements: number;
  readonly layers: number;
  readonly onlineMaps: number;
  readonly photos: number;
}

const json = (v: unknown) => strToU8(JSON.stringify(v));

/**
 * Self-contained ZIP of everything the user created. Offline map files are excluded: they are
 * large, the user already has the source files, and they are re-importable.
 */
export async function createBackup(
  db: AppDatabase,
  photos: PhotoStore,
  appVersion: string,
  now = Date.now(),
): Promise<{ bytes: Uint8Array; counts: BackupCounts }> {
  const [tracks, trackPoints, waypoints, measurements, layers, onlineMaps] = await Promise.all([
    db.getAll('tracks'),
    db.getAll('trackPoints'),
    db.getAll('waypoints'),
    db.getAll('measurements'),
    db.getAll('layers'),
    db.getAll('onlineMaps'),
  ]);
  const manifest: BackupManifest = { format: BACKUP_FORMAT, formatVersion: FORMAT_VERSION, schemaVersion: SCHEMA_VERSION, createdAt: now, appVersion };
  const files: Zippable = {
    'manifest.json': json(manifest),
    'tracks.json': json(tracks),
    'trackPoints.json': json(trackPoints),
    'waypoints.json': json(waypoints),
    'measurements.json': json(measurements),
    'layers.json': json(layers),
    'onlineMaps.json': json(onlineMaps),
  };
  let photoCount = 0;
  for (const name of new Set(waypoints.flatMap((w) => w.photos ?? []))) {
    try {
      // JPEGs are already compressed: store, don't deflate.
      files[`photos/${name}`] = [await photos.read(name), { level: 0 }];
      photoCount++;
    } catch {
      // Referenced photo missing on disk: back up the rest rather than failing.
    }
  }
  return {
    bytes: zipSync(files, { level: 6 }),
    counts: {
      tracks: tracks.length,
      trackPoints: trackPoints.length,
      waypoints: waypoints.length,
      measurements: measurements.length,
      layers: layers.length,
      onlineMaps: onlineMaps.length,
      photos: photoCount,
    },
  };
}

function parseArray<T>(files: Record<string, Uint8Array>, name: string, schema: z.ZodType<T>): T[] {
  const raw = files[name];
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(strFromU8(raw));
  } catch {
    throw new ImportError('invalid', `${name}: malformed JSON`);
  }
  const parsed = z.array(schema).safeParse(data);
  if (!parsed.success) throw new ImportError('invalid', `${name}: ${parsed.error.issues[0]?.message ?? 'invalid'}`);
  return parsed.data;
}

export function readBackupManifest(files: Record<string, Uint8Array>): BackupManifest {
  const raw = files['manifest.json'];
  if (!raw) throw new ImportError('not_backup', 'Not a backup: manifest.json missing');
  let data: unknown;
  try {
    data = JSON.parse(strFromU8(raw));
  } catch {
    throw new ImportError('invalid', 'Malformed manifest');
  }
  const m = manifestSchema.safeParse(data);
  if (!m.success) throw new ImportError('not_backup', 'Not a backup of this app');
  if (m.data.schemaVersion > SCHEMA_VERSION) {
    throw new ImportError('newer_version', 'Backup comes from a newer app version; update the app first');
  }
  return m.data;
}

/**
 * Validates EVERYTHING before writing anything, then writes all records in one IndexedDB
 * transaction: a bad backup can never leave the DB half-restored. Records are upserted by id;
 * restored tracks replace their points so repeated restores don't duplicate them.
 */
export async function restoreBackup(db: AppDatabase, photos: PhotoStore, bytes: Uint8Array): Promise<BackupCounts> {
  const files = safeUnzip(bytes, (n) => n === 'manifest.json' || n.endsWith('.json') || n.startsWith('photos/'));
  readBackupManifest(files);

  const tracks: Track[] = parseArray(files, 'tracks.json', trackSchema);
  const trackIds = new Set(tracks.map((t) => t.id));
  const trackPoints: TrackPoint[] = parseArray(files, 'trackPoints.json', trackPointSchema).filter((p) => trackIds.has(p.trackId));
  const measurements: Measurement[] = parseArray(files, 'measurements.json', measurementSchema);
  const layers: ImportedLayer[] = parseArray(files, 'layers.json', layerSchema);
  const onlineMaps: OnlineMap[] = parseArray(files, 'onlineMaps.json', onlineMapSchema);

  const photoFiles = Object.entries(files)
    .filter(([n]) => n.startsWith('photos/'))
    .map(([n, data]) => [n.slice('photos/'.length), data] as const)
    .filter(([n]) => isPhotoName(n));
  const available = new Set(photoFiles.map(([n]) => n));
  const waypoints: Waypoint[] = parseArray(files, 'waypoints.json', waypointSchema).map((w) =>
    w.photos ? { ...w, photos: w.photos.filter((p) => available.has(p)) } : w,
  );

  // Photos first: IDB transactions auto-commit across non-IDB awaits, so file I/O can't sit inside one.
  for (const [name, data] of photoFiles) await photos.save(data, name);

  const tx = db.transaction(['tracks', 'trackPoints', 'waypoints', 'measurements', 'layers', 'onlineMaps'], 'readwrite');
  const pointsStore = tx.objectStore('trackPoints');
  for (const t of tracks) {
    let cursor = await pointsStore.index('byTrackTime').openCursor(IDBKeyRange.bound([t.id, -Infinity], [t.id, Infinity]));
    while (cursor) {
      await cursor.delete();
      cursor = await cursor.continue();
    }
    await tx.objectStore('tracks').put(t);
  }
  for (const p of trackPoints) await pointsStore.add(p);
  for (const w of waypoints) await tx.objectStore('waypoints').put(w);
  for (const m of measurements) await tx.objectStore('measurements').put(m);
  for (const l of layers) await tx.objectStore('layers').put(l);
  for (const m of onlineMaps) await tx.objectStore('onlineMaps').put(m);
  await tx.done;

  return {
    tracks: tracks.length,
    trackPoints: trackPoints.length,
    waypoints: waypoints.length,
    measurements: measurements.length,
    layers: layers.length,
    onlineMaps: onlineMaps.length,
    photos: photoFiles.length,
  };
}

const BACKUP_INTERVAL_MS = 30 * 24 * 60 * 60 * 1000;

/** Nag only when there is something to lose. */
export const backupDue = (lastBackupAt: number | null, now: number, hasData: boolean): boolean =>
  hasData && (lastBackupAt === null || now - lastBackupAt > BACKUP_INTERVAL_MS);
