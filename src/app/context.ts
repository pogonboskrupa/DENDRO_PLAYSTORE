import { isMessageKey, type Locale, type Translator } from '../core/i18n';
import { StorageUnavailableError } from '../core/storage/db';
import { ImportError } from '../io/limits';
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

const rawMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/**
 * User-facing, translated error text. Known failures carry a stable code (ImportError,
 * native plugin rejections, geolocation); anything else falls back to a generic message
 * with the technical detail in parentheses for support.
 */
export function describeError(t: Translator, err: unknown): string {
  if (err instanceof ImportError) return t(`error.import.${err.code}`);
  if (err instanceof StorageUnavailableError) return t('app.storageError');
  const code = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code: unknown }).code) : '';
  const key = `error.${code}`;
  if (code && isMessageKey(key)) return t(key);
  return t('error.unknown', { detail: rawMessage(err).slice(0, 120) });
}

export const isCancelled = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && 'code' in err && (err as { code: unknown }).code === 'CANCELLED';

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
