import { test as base, expect } from '@playwright/test';

// 1×1 PNG served for every online tile so tests never hit the network.
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const TILE_HOSTS = /(^|\.)tile\.opentopomap\.org$|^tiles\.example\.com$/;

interface Fixtures {
  /** null = no stored preference (tests the app default). */
  appLocale: 'bs' | 'en' | null;
  tileRequests: string[];
  autoChecks: void;
}

export const test = base.extend<Fixtures>({
  appLocale: ['en', { option: true }],
  tileRequests: async ({}, use) => use([]),
  autoChecks: [
    async ({ page, appLocale, tileRequests }, use) => {
      const disallowed: string[] = [];
      const errors: string[] = [];
      await page.route((url) => TILE_HOSTS.test(url.hostname), (route) => {
        tileRequests.push(route.request().url());
        return route.fulfill({ status: 200, contentType: 'image/png', body: PNG });
      });
      page.on('request', (req) => {
        const url = new URL(req.url());
        if (['localhost', '127.0.0.1'].includes(url.hostname) || ['data:', 'blob:'].includes(url.protocol)) return;
        // Only map tile images may leave the device.
        if (!(TILE_HOSTS.test(url.hostname) && req.resourceType() === 'image')) disallowed.push(`${req.resourceType()} ${req.url()}`);
      });
      page.on('pageerror', (err) => errors.push(err.message));
      page.on('console', (msg) => {
        if (msg.type() === 'error') errors.push(msg.text());
      });
      if (appLocale) {
        await page.addInitScript((locale) => {
          if (!localStorage.getItem('bih-sumar.settings.v1')) {
            localStorage.setItem('bih-sumar.settings.v1', JSON.stringify({ locale, locationDisclosureAccepted: false }));
          }
        }, appLocale);
      }
      await use();
      expect(disallowed, 'only tile images may go to the internet').toEqual([]);
      expect(errors, 'no console errors / CSP violations').toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
