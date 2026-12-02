import type { Locale, Translator } from '../core/i18n';
import type { AppDatabase } from '../core/storage/db';
import type { PhotoStore } from '../core/storage/photos';
import type { Settings } from '../core/storage/settings';
import type { DemSampler } from '../map/dem';
import type { MapView } from '../map/map';
import type { Recorder } from '../rec/recorder';

export interface App {
  settings: Settings;
  locale: Locale;
  t: Translator;
  readonly view: MapView;
  readonly db: AppDatabase;
  readonly photos: PhotoStore;
  recorder: Recorder;
  dem: DemSampler | null;
  /** Re-reads data and redraws map overlays and the open panel. */
  refresh(): Promise<void>;
}

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export function formatDuration(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

export function formatBytes(n: number): string {
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}
