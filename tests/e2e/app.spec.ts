import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const recordButton = (page: Page) => page.locator('#btn-record');

test('boots straight to the map with no login', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#map.leaflet-container')).toBeVisible();
  await expect(page.locator('.leaflet-control-scale')).toBeVisible();
  await expect(page.locator('#banner')).toBeHidden();
});

test.describe('language', () => {
  test.use({ appLocale: null, locale: 'en-US' });

  test('is Bosnian by default even on an English phone', async ({ page }) => {
    await page.goto('/');
    await expect(recordButton(page)).toHaveText('Snimaj trag');
    await expect(page.locator('html')).toHaveAttribute('lang', 'bs');
    await expect(page.locator('.leaflet-control-zoom-in')).toHaveAttribute('title', 'Uvećaj');
  });

  test('can be switched to English in Postavke and is remembered', async ({ page }) => {
    await page.goto('/');
    await page.locator('#btn-settings').click();
    await page.selectOption('#sel-locale', 'en');
    await page.locator('#dlg-settings button[value=close]').click();
    await expect(recordButton(page)).toHaveText('Record track');
    await page.reload();
    await expect(recordButton(page)).toHaveText('Record track');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  });
});

test('shows disclosure before location use; declining does nothing', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await page.goto('/');
  await page.locator('#btn-locate').click();
  const dialog = page.locator('#dlg-location');
  await expect(dialog).toBeVisible();
  await dialog.locator('button[value=cancel]').click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('path.leaflet-interactive')).toHaveCount(0);
});

test('records a track to IndexedDB after consent', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 44.86, longitude: 16.15, accuracy: 5 });
  await page.goto('/');

  await recordButton(page).click();
  await page.locator('#dlg-location button[value=accept]').click();
  await expect(recordButton(page)).toHaveAttribute('aria-pressed', 'true');

  await context.setGeolocation({ latitude: 44.861, longitude: 16.151, accuracy: 5 });
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve, reject) => {
            const req = indexedDB.open('bih-sumar');
            req.onerror = () => reject(req.error);
            req.onsuccess = () => {
              const c = req.result.transaction('trackPoints').objectStore('trackPoints').count();
              c.onsuccess = () => {
                resolve(c.result);
                req.result.close();
              };
            };
          }),
      ),
    )
    .toBeGreaterThanOrEqual(1);

  await recordButton(page).click();
  await expect(recordButton(page)).toHaveAttribute('aria-pressed', 'false');
  await expect(recordButton(page)).toHaveText('Record track');
});

test('recovers journal fixes written while the app was dead', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 44.86, longitude: 16.15, accuracy: 5 });
  await page.goto('/');
  await recordButton(page).click();
  await page.locator('#dlg-location button[value=accept]').click();
  await expect(recordButton(page)).toHaveAttribute('aria-pressed', 'true');

  // Simulate the service journaling 3 more fixes after the WebView died, then a reboot.
  await page.evaluate(() => {
    const key = 'bih-sumar.dev.bglocation';
    const s = JSON.parse(localStorage.getItem(key) ?? '{}') as {
      journal: { seq: number; t: number; lat: number; lon: number; acc: number }[];
    };
    const last = s.journal[s.journal.length - 1]!;
    for (let i = 1; i <= 3; i++) {
      s.journal.push({ seq: last.seq + i, t: last.t + i * 10_000, lat: last.lat + i * 0.0002, lon: last.lon, acc: 5 });
    }
    localStorage.setItem(key, JSON.stringify(s));
  });
  await page.reload();

  await expect(page.locator('#toast')).toContainText('Recording was interrupted');
  await expect(recordButton(page)).toHaveAttribute('aria-pressed', 'false');
  const stored = await page.evaluate(
    () =>
      new Promise<number>((resolve, reject) => {
        const req = indexedDB.open('bih-sumar');
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          const c = req.result.transaction('trackPoints').objectStore('trackPoints').count();
          c.onsuccess = () => {
            resolve(c.result);
            req.result.close();
          };
        };
      }),
  );
  expect(stored).toBe(4);
});
