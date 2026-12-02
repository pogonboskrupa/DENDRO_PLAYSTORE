import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { AppDatabase } from '../core/storage/db';
import type { OfflineMap, OfflineMapFormat, OfflineMapKind } from '../core/storage/schema';

/** What the native importer reports. All strings come from the user's file: untrusted. */
export interface NativeMapInfo {
  readonly id: string;
  readonly fileName: string;
  readonly format: OfflineMapFormat;
  readonly minZoom: number;
  readonly maxZoom: number;
  readonly sizeBytes: number;
  readonly name?: string;
  readonly attribution?: string;
  readonly tileFormat?: string;
  readonly encoding?: string;
  readonly description?: string;
  readonly bounds?: readonly [number, number, number, number];
}

export interface OfflineMapsPlugin {
  importMap(): Promise<NativeMapInfo>;
  deleteMap(options: { id: string }): Promise<void>;
  listFiles(): Promise<{ ids: string[] }>;
  addListener(event: 'importProgress', l: (p: { copied: number; total: number }) => void): Promise<PluginListenerHandle>;
}

export const OfflineMaps = registerPlugin<OfflineMapsPlugin>('OfflineMaps');

export const offlineMapsSupported = (): boolean => Capacitor.isNativePlatform();

export const TILE_PATH = '/_offline_tiles';

/** Served by the native TileWebViewClient on the app's own origin. */
export const tileUrlTemplate = (id: string, origin: string = location.origin): string => `${origin}${TILE_PATH}/${id}/{z}/{x}/{y}`;

/** Terrarium-encoded elevation tiles are detected by metadata or by a telling name. */
export function guessKind(info: NativeMapInfo): OfflineMapKind {
  if (info.encoding?.toLowerCase() === 'terrarium') return 'dem';
  const label = `${info.name ?? ''} ${info.fileName} ${info.description ?? ''}`.toLowerCase();
  return /terrarium|\bdem\b|elevation|nadmorsk|visin/.test(label) ? 'dem' : 'raster';
}

/** Leaflet renders attribution as HTML; map metadata must never be able to inject markup. */
export function escapeHtml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&#39;', '"': '&quot;' })[c]!);
}

export function toOfflineMap(info: NativeMapInfo, now = Date.now()): OfflineMap {
  const name = (info.name?.trim() || info.fileName.replace(/\.(mbtiles|sqlitedb)$/i, '')).slice(0, 200);
  return {
    id: info.id,
    name,
    format: info.format,
    kind: guessKind(info),
    minZoom: info.minZoom,
    maxZoom: info.maxZoom,
    ...(info.bounds ? { bounds: info.bounds } : {}),
    attribution: (info.attribution ?? '').slice(0, 500),
    createdAt: now,
    sizeBytes: info.sizeBytes,
  };
}

export async function importOfflineMap(db: AppDatabase): Promise<OfflineMap> {
  const map = toOfflineMap(await OfflineMaps.importMap());
  await db.put('maps', map);
  return map;
}

export async function removeOfflineMap(db: AppDatabase, id: string): Promise<void> {
  await OfflineMaps.deleteMap({ id });
  await db.delete('maps', id);
}

/** Drops registry entries whose file vanished (e.g. restored on a new phone without maps). */
export async function reconcileOfflineMaps(db: AppDatabase): Promise<readonly OfflineMap[]> {
  const maps = await db.getAll('maps');
  if (!offlineMapsSupported()) return maps;
  const { ids } = await OfflineMaps.listFiles();
  const present = new Set(ids);
  const stale = maps.filter((m) => !present.has(m.id));
  for (const m of stale) await db.delete('maps', m.id);
  return maps.filter((m) => present.has(m.id));
}
