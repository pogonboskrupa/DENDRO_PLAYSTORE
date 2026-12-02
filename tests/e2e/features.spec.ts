import { readFile } from 'node:fs/promises';
import { expect, PNG, test } from './fixtures';
import type { Page } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

async function addWaypoint(page: Page, name: string, withPhoto = false) {
  await page.locator('#btn-waypoint').click();
  const dlg = page.locator('dialog[open]');
  await dlg.getByLabel('Name').fill(name);
  await dlg.getByLabel('Description').fill('Bukva, Ø 45 cm');
  if (withPhoto) {
    await dlg.locator('input[type=file]').setInputFiles({ name: 'p.png', mimeType: 'image/png', buffer: PNG });
    await expect(dlg.locator('.thumbs img')).toHaveCount(1);
  }
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(dlg).toHaveCount(0);
}

async function openTab(page: Page, tab: string) {
  if (await page.locator('#sheet').isHidden()) await page.locator('#btn-menu').click();
  await page.getByRole('tab', { name: tab }).click();
}

test('waypoint with photo is saved, listed and editable', async ({ page }) => {
  await addWaypoint(page, 'Bukva 1', true);
  await openTab(page, 'Points');
  await expect(page.locator('.row', { hasText: 'Bukva 1' })).toContainText('📷 1');
  await page.locator('.row', { hasText: 'Bukva 1' }).getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('dialog[open] .thumbs img')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/waypoint-dialog.png' });
  await page.locator('dialog[open]').getByRole('button', { name: 'Cancel' }).click();
});

test('measures a polygon area and saves it', async ({ page }) => {
  await page.locator('#btn-measure').click();
  await page.locator('#measure-bar').getByRole('button', { name: 'Area' }).click();
  const box = (await page.locator('#map').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  for (const [dx, dy] of [[-60, -60], [60, -60], [60, 60], [-60, 60]]) await page.mouse.click(cx + dx!, cy + dy!);
  await expect(page.locator('.measure-result')).toContainText(/Area: [\d.]+ (ha|m²|km²)/);
  await page.screenshot({ path: 'test-results/measure.png' });
  await page.locator('#measure-bar').getByRole('button', { name: 'Finish' }).click();
  await page.locator('dialog[open] input').fill('Parcela A');
  await page.locator('dialog[open]').getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#measure-bar')).toBeHidden();
  await openTab(page, 'Measure');
  await expect(page.locator('.row', { hasText: 'Parcela A' })).toContainText(/ha|m²|km²/);
});

test('imports a GeoJSON layer and toggles it', async ({ page }) => {
  await openTab(page, 'Layers');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /Import GPX/ }).click();
  await (await chooser).setFiles({
    name: 'odsjeci.geojson',
    mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: { name: '<b>x</b>' }, geometry: { type: 'Polygon', coordinates: [[[17, 44], [17.1, 44], [17.1, 44.1], [17, 44]]] } },
        { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [500, 44] } },
      ],
    })),
  });
  await expect(page.locator('#toast')).toContainText('Imported: 1 features (1 skipped)');
  await expect(page.locator('.row', { hasText: 'odsjeci.geojson' })).toBeVisible();
  await page.locator('.row', { hasText: 'odsjeci.geojson' }).getByRole('button', { name: 'Show' }).click();
  await expect(page.locator('#sheet')).toBeHidden();
  const box = (await page.locator('#map').boundingBox())!;
  // Triangle occupies the lower-right half of its bounds.
  const centre = { x: box.x + box.width / 2 + 40, y: box.y + box.height / 2 + 30 };
  await page.waitForTimeout(400); // fitBounds animation
  await page.mouse.click(centre.x, centre.y);
  // Imported property HTML must render as text.
  await expect(page.locator('.leaflet-popup table.props td')).toHaveText('<b>x</b>');
  await expect(page.locator('.leaflet-popup b')).toHaveCount(0);
  await page.locator('.leaflet-popup-close-button').click();

  await openTab(page, 'Layers');
  await page.locator('.row', { hasText: 'odsjeci.geojson' }).getByLabel('Visible').uncheck();
  await page.locator('#btn-menu').click();
  await page.mouse.click(centre.x, centre.y);
  await expect(page.locator('.leaflet-popup')).toHaveCount(0);
});

test('exports a track as GPX', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 44.86, longitude: 16.15, accuracy: 5 });
  await page.locator('#btn-record').click();
  await page.locator('#dlg-location button[value=accept]').click();
  await expect(page.locator('#btn-record')).toHaveAttribute('aria-pressed', 'true');
  await page.waitForTimeout(300);
  await page.locator('#btn-record').click();
  await expect(page.locator('#btn-record')).toHaveAttribute('aria-pressed', 'false');

  await openTab(page, 'Tracks');
  await page.locator('.row').first().getByRole('button', { name: 'Export' }).click();
  const download = page.waitForEvent('download');
  await page.locator('dialog[open]').getByRole('button', { name: 'GPX' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.gpx$/);
  const gpx = await readFile((await file.path())!, 'utf8');
  expect(gpx).toContain('<trkpt lat="44.86" lon="16.15">');
});

test('backup → wipe → restore brings data back', async ({ page }) => {
  await addWaypoint(page, 'Jela 7', true);
  await openTab(page, 'Backup');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Create backup' }).click();
  const zipPath = (await (await download).path())!;
  await expect(page.locator('#toast')).toContainText('Backup created (0 tracks, 1 points, 1 photos)');
  await expect(page.getByText(/Last backup:/)).toBeVisible();

  // Simulate a new phone: wipe all app storage.
  await page.evaluate(async () => {
    localStorage.removeItem('bih-sumar.dev.bglocation');
    for (const db of await indexedDB.databases()) if (db.name) indexedDB.deleteDatabase(db.name);
  });
  await page.reload();
  await openTab(page, 'Points');
  await expect(page.getByText('Nothing saved yet.')).toBeVisible();

  await openTab(page, 'Backup');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Restore from backup' }).click();
  await (await chooser).setFiles(zipPath);
  await page.locator('dialog[open]').getByRole('button', { name: 'Restore from backup' }).click();
  await expect(page.locator('#toast')).toContainText('Restored: 0 tracks, 1 points');
  await openTab(page, 'Points');
  await expect(page.locator('.row', { hasText: 'Jela 7' })).toContainText('📷 1');
  await page.screenshot({ path: 'test-results/points-tab.png' });
});

test('OpenTopoMap is the default base map', async ({ page, tileRequests }) => {
  await expect.poll(() => tileRequests.filter((u) => u.includes('opentopomap.org')).length).toBeGreaterThan(0);
  await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenTopoMap');
});

test('adds a custom online map by URL, rejecting invalid input first', async ({ page, tileRequests }) => {
  await openTab(page, 'Maps');
  await page.getByRole('button', { name: /Add online map/ }).click();
  let dlg = page.locator('dialog[open]');
  await dlg.getByLabel('Name').fill('Satelit');
  await expect(dlg.getByLabel('Subdomains for {s}')).toHaveValue('abc');
  await dlg.getByLabel('Subdomains for {s}').fill('bad subs');
  await dlg.getByLabel('Tile URL (XYZ)').fill('https://tiles.example.com/{z}/{x}/{y}.jpg');
  await dlg.getByRole('button', { name: 'Save' }).click();
  dlg = page.locator('dialog[open]');
  await expect(dlg.getByRole('alert')).toContainText('Subdomains may contain only letters and digits');
  await dlg.getByLabel('Subdomains for {s}').fill('abc');
  await dlg.getByLabel('Tile URL (XYZ)').fill('http://tiles.example.com/{z}/{x}/{y}.jpg');
  await dlg.getByRole('button', { name: 'Save' }).click();
  dlg = page.locator('dialog[open]');
  await expect(dlg.getByRole('alert')).toHaveText('The address must start with https://');
  await expect(dlg.getByLabel('Name')).toHaveValue('Satelit');
  await dlg.getByLabel('Tile URL (XYZ)').fill('https://tiles.example.com/{z}/{x}/{y}.jpg');
  await dlg.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#toast')).toContainText('Map “Satelit” added.');
  await expect.poll(() => tileRequests.filter((u) => u.includes('tiles.example.com')).length).toBeGreaterThan(0);
  await expect(page.getByRole('radio', { name: 'Satelit' })).toBeChecked();
  await expect(page.locator('.leaflet-control-attribution')).toContainText('tiles.example.com');

  // Explicit "no base map" sticks across reloads.
  await page.getByRole('radio', { name: 'No base map' }).check();
  // The choice is saved asynchronously; wait for its visible effect before reloading.
  await expect(page.locator('.leaflet-control-attribution')).toContainText('No base map');
  await page.reload();
  await openTab(page, 'Maps');
  await expect(page.getByRole('radio', { name: 'No base map' })).toBeChecked();
  await page.screenshot({ path: 'test-results/maps-tab.png' });
});

test('explains that the tile cache needs the Android app when run in a browser', async ({ page }) => {
  await openTab(page, 'Maps');
  await expect(page.getByRole('heading', { name: 'Online map cache' })).toBeVisible();
  await expect(page.getByText('Online map caching works only in the Android app.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Clear cache' })).toHaveCount(0);
});
