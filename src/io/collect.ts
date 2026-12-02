import type { AppDatabase } from '../core/storage/db';
import { getTrackPoints } from '../rec/trackRepo';
import type { ExportBundle } from './exportModel';

export interface Selection {
  readonly trackIds?: readonly string[];
  readonly waypointIds?: readonly string[];
  readonly measurementIds?: readonly string[];
}

/** Omitted selection keys mean "all"; an empty array means "none". */
export async function collectBundle(db: AppDatabase, name: string, sel: Selection = {}): Promise<ExportBundle> {
  const pick = <T extends { id: string }>(all: T[], ids?: readonly string[]) =>
    ids === undefined ? all : all.filter((x) => ids.includes(x.id));
  const tracks = pick(await db.getAll('tracks'), sel.trackIds);
  return {
    name,
    tracks: await Promise.all(
      tracks.map(async (t) => ({
        name: t.name,
        points: (await getTrackPoints(db, t.id)).map((p) => ({
          lat: p.lat,
          lon: p.lon,
          t: p.t,
          ...(p.ele !== undefined ? { ele: p.ele } : {}),
        })),
      })),
    ),
    waypoints: pick(await db.getAll('waypoints'), sel.waypointIds).map((w) => ({
      name: w.name,
      note: w.note,
      lat: w.lat,
      lon: w.lon,
      t: w.createdAt,
      ...(w.ele !== undefined ? { ele: w.ele } : {}),
    })),
    measurements: pick(await db.getAll('measurements'), sel.measurementIds).map((m) => ({
      name: m.name,
      kind: m.kind,
      points: m.points,
    })),
  };
}

/** File names safe on Android, Windows and in share targets (Viber/WhatsApp keep them). */
export function safeFileName(base: string, ext: string): string {
  const cleaned = base
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[đĐ]/g, (c) => (c === 'đ' ? 'dj' : 'Dj'))
    .replace(/[^A-Za-z0-9._ -]+/g, '_')
    .trim()
    .slice(0, 80);
  return `${cleaned || 'export'}.${ext}`;
}
