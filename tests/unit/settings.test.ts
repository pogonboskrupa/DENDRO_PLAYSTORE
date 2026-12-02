import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, type KeyValueStore } from '../../src/core/storage/settings';

const memoryStore = (): KeyValueStore & { data: Map<string, string> } => {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v) };
};

describe('settings', () => {
  it('round-trips', () => {
    const store = memoryStore();
    const s = { locale: 'en', locationDisclosureAccepted: true } as const;
    expect(saveSettings(store, s)).toBe(true);
    expect(loadSettings(store)).toEqual(s);
  });

  it('falls back to defaults on corrupt or hostile data', () => {
    const store = memoryStore();
    store.setItem('bih-sumar.settings.v1', '{not json');
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
    store.setItem('bih-sumar.settings.v1', JSON.stringify({ locale: 'xx', locationDisclosureAccepted: 'yes' }));
    expect(loadSettings(store)).toEqual(DEFAULT_SETTINGS);
  });

  it('survives a throwing store', () => {
    const throwing: KeyValueStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(loadSettings(throwing)).toEqual(DEFAULT_SETTINGS);
    expect(saveSettings(throwing, DEFAULT_SETTINGS)).toBe(false);
    expect(loadSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});
