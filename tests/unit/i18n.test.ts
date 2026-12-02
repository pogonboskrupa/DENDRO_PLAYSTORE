import { describe, expect, it } from 'vitest';
import { bs } from '../../src/core/i18n/bs';
import { en } from '../../src/core/i18n/en';
import { createTranslator, detectLocale, format } from '../../src/core/i18n';

const placeholders = (s: string): string[] => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1] ?? '').sort();

describe('i18n', () => {
  it('en has exactly the bs keys', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(bs).sort());
  });

  it('translations keep the same placeholders', () => {
    for (const key of Object.keys(bs) as (keyof typeof bs)[]) {
      expect(placeholders(en[key]), key).toEqual(placeholders(bs[key]));
    }
  });

  it('formats params and leaves unknown placeholders intact', () => {
    expect(format('{a} i {b}', { a: 1 })).toBe('1 i {b}');
  });

  it('does not resolve prototype keys as params', () => {
    expect(format('{toString}', {})).toBe('{toString}');
  });

  it('detects locale from navigator.languages', () => {
    expect(detectLocale(['hr-HR', 'en'])).toBe('bs');
    expect(detectLocale(['de-DE', 'en-US'])).toBe('en');
    expect(detectLocale([])).toBe('en');
  });

  it('translates', () => {
    expect(createTranslator('en')('map.locationError', { reason: 'x' })).toBe('Location unavailable: x');
  });
});
