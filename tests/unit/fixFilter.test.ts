import { describe, expect, it } from 'vitest';
import { acceptFix } from '../../src/rec/fixFilter';

const fix = (o: Partial<{ lat: number; lon: number; t: number; acc: number }> = {}) => ({
  lat: 44.8,
  lon: 15.9,
  t: 1000,
  acc: 5,
  ...o,
});

describe('acceptFix', () => {
  it('accepts a good fix', () => expect(acceptFix(fix(), null)).toBe(true));
  it('rejects poor accuracy', () => expect(acceptFix(fix({ acc: 120 }), null)).toBe(false));
  it('rejects NaN and out-of-range coordinates', () => {
    expect(acceptFix(fix({ lat: Number.NaN }), null)).toBe(false);
    expect(acceptFix(fix({ lon: 181 }), null)).toBe(false);
  });
  it('rejects replayed or older fixes', () => {
    expect(acceptFix(fix({ t: 1000 }), fix({ t: 1000 }))).toBe(false);
    expect(acceptFix(fix({ t: 900 }), fix({ t: 1000 }))).toBe(false);
    expect(acceptFix(fix({ t: 1001 }), fix({ t: 1000 }))).toBe(true);
  });
});
