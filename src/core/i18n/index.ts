import { bs, type MessageKey } from './bs';
import { en } from './en';

export const LOCALES = ['bs', 'en'] as const;
export type Locale = (typeof LOCALES)[number];
export type { MessageKey };

const catalogs: Readonly<Record<Locale, Readonly<Record<MessageKey, string>>>> = { bs, en };

export const isLocale = (v: unknown): v is Locale =>
  typeof v === 'string' && (LOCALES as readonly string[]).includes(v);

/** Maps BCP-47 tags to a supported locale; hr/sr/sh share enough vocabulary to fall back to bs. */
export function detectLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const base = tag.toLowerCase().split('-')[0] ?? '';
    if (['bs', 'hr', 'sr', 'sh', 'cnr'].includes(base)) return 'bs';
    if (base === 'en') return 'en';
  }
  return 'en';
}

export type Params = Readonly<Record<string, string | number>>;

export function format(template: string, params: Params = {}): string {
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    Object.hasOwn(params, name) ? String(params[name]) : match,
  );
}

export type Translator = (key: MessageKey, params?: Params) => string;

export const createTranslator =
  (locale: Locale): Translator =>
  (key, params) =>
    format(catalogs[locale][key], params);

export const isMessageKey = (key: string): key is MessageKey => Object.hasOwn(bs, key);
