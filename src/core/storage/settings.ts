import { isLocale, type Locale } from '../i18n';

/** Small UI preferences only. Bulk data (tracks, points, photos) belongs in IndexedDB. */
export interface Settings {
  readonly locale: Locale | null;
  readonly locationDisclosureAccepted: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  locale: null,
  locationDisclosureAccepted: false,
};

const KEY = 'bih-sumar.settings.v1';

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function parse(raw: string | null): Settings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return DEFAULT_SETTINGS;
    const rec = data as Record<string, unknown>;
    return {
      locale: isLocale(rec['locale']) ? rec['locale'] : DEFAULT_SETTINGS.locale,
      locationDisclosureAccepted: rec['locationDisclosureAccepted'] === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function loadSettings(store: KeyValueStore | null): Settings {
  try {
    return parse(store?.getItem(KEY) ?? null);
  } catch {
    return DEFAULT_SETTINGS;
  }
}

/** Returns false when persisting failed (private mode, quota); the caller keeps the in-memory value. */
export function saveSettings(store: KeyValueStore | null, settings: Settings): boolean {
  try {
    store?.setItem(KEY, JSON.stringify(settings));
    return store !== null;
  } catch {
    return false;
  }
}

export function safeLocalStorage(): KeyValueStore | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
