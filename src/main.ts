import './ui/styles.css';
import { APP_NAME } from './config/app';
import { createTranslator, detectLocale, isLocale, isMessageKey, type Locale } from './core/i18n';
import { BgLocation } from './core/platform/location';
import { openAppDb, requestPersistence, type AppDatabase } from './core/storage/db';
import { createFilesystemPhotoStore } from './core/storage/photos';
import { loadSettings, safeLocalStorage } from './core/storage/settings';
import { listWaypoints } from './features/waypointRepo';
import { backupDue } from './io/backup';
import { DemSampler, imageTileLoader } from './map/dem';
import { createMap } from './map/map';
import { reconcileOfflineMaps } from './map/offlineMaps';
import { Recorder } from './rec/recorder';
import { type App, errorMessage } from './app/context';
import { MeasureMode } from './app/measureMode';
import { onLocate, onRecordToggle, rememberFix, resumeRecording, syncRecordButton, updateSettings } from './app/recording';
import { createSheet, type Sheet } from './app/sheet';
import { openWaypointEditor } from './app/waypointDialog';
import { showAbout } from './ui/dialogs';
import { applyTranslations, byId, toast } from './ui/dom';

function render(app: App, locale: Locale, sheet: Sheet): void {
  app.locale = locale;
  app.t = createTranslator(locale);
  document.documentElement.lang = locale;
  applyTranslations(document, (k) => (isMessageKey(k) ? app.t(k) : k));
  byId('disclosure-body', HTMLParagraphElement).textContent = app.t('disclosure.location.body', { app: APP_NAME });
  byId('app-version', HTMLElement).textContent = `v${__APP_VERSION__}`;
  byId('sel-locale', HTMLSelectElement).value = locale;
  syncRecordButton(app);
  void sheet.render();
}

/** Redraws everything derived from the DB. Cheap enough to call after any mutation. */
async function drawOverlays(app: App, drawnLayers: Set<string>): Promise<void> {
  const { db, view } = app;
  view.setWaypoints(await listWaypoints(db), (wp) => void openWaypointEditor(app, wp));
  view.setMeasurements(await db.getAll('measurements'));

  const layers = await db.getAll('layers');
  const visible = new Set(layers.filter((l) => l.visible).map((l) => l.id));
  for (const id of drawnLayers) if (!visible.has(id)) view.setImportedLayer(id, null);
  for (const l of layers) if (l.visible && !drawnLayers.has(l.id)) view.setImportedLayer(l.id, l.geojson);
  drawnLayers.clear();
  for (const id of visible) drawnLayers.add(id);

  const maps = await db.getAll('maps');
  const baseId = await db.get('meta', 'activeBaseMap');
  view.setBaseMap(maps.find((m) => m.id === baseId && m.kind === 'raster') ?? null, app.t('map.attribution.none'));
  const demKey = await db.get('meta', 'activeDem');
  const dem = maps.find((m) => m.id === demKey && m.kind === 'dem');
  if (!dem) app.dem = null;
  else if (app.dem?.zoom !== dem.maxZoom || demId !== dem.id) {
    demId = dem.id;
    app.dem = new DemSampler(imageTileLoader((z, x, y) => `${location.origin}/_offline_tiles/${dem.id}/${z}/${x}/${y}`), dem.maxZoom);
  }
}
let demId: string | null = null;

function storageFailed(message: string): void {
  const banner = byId('banner', HTMLDivElement);
  banner.textContent = message;
  banner.hidden = false;
  for (const id of ['btn-record', 'btn-waypoint', 'btn-measure', 'btn-menu']) byId(id, HTMLButtonElement).disabled = true;
}

async function boot(): Promise<void> {
  const settings = loadSettings(safeLocalStorage());
  const locale = settings.locale ?? detectLocale(navigator.languages);
  const t = createTranslator(locale);
  applyTranslations(document, (k) => (isMessageKey(k) ? t(k) : k));

  // The map must come up even if storage fails: viewing works without persistence.
  const view = createMap(byId('map', HTMLElement), t('map.attribution.none'));

  let db: AppDatabase;
  try {
    db = await openAppDb();
    void requestPersistence();
  } catch (err) {
    console.error(err);
    storageFailed(t('app.storageError'));
    return;
  }

  const drawnLayers = new Set<string>();
  let sheet: Sheet | null = null;
  const app: App = {
    settings,
    locale,
    t,
    view,
    db,
    photos: createFilesystemPhotoStore(),
    dem: null,
    recorder: new Recorder({
      db,
      location: BgLocation,
      onFix: (fix) => {
        rememberFix(fix);
        view.extendLiveTrack([fix.lat, fix.lon]);
        view.showFix(fix, false);
      },
      onError: (err) => toast(app.t('rec.saveError', { reason: errorMessage(err) })),
      onPauseChange: (paused) => {
        if (paused) toast(app.t('rec.paused'));
      },
    }),
    async refresh() {
      try {
        await drawOverlays(app, drawnLayers);
      } catch (err) {
        toast(errorMessage(err));
      }
      await sheet?.render();
    },
  };

  const closeSheet = () => sheet?.close();
  sheet = createSheet(app, closeSheet);
  const measureMode = new MeasureMode(app);

  render(app, locale, sheet);
  try {
    await reconcileOfflineMaps(db);
  } catch (err) {
    console.warn('Offline map reconcile failed', err);
  }
  await app.refresh();
  await resumeRecording(app);

  const last = await db.get('meta', 'lastBackupAt');
  const hasData = (await db.count('tracks')) + (await db.count('waypoints')) > 0;
  if (backupDue(typeof last === 'number' ? last : null, Date.now(), hasData)) toast(app.t('backup.due'), 6000);

  byId('sel-locale', HTMLSelectElement).addEventListener('change', (e) => {
    const value = (e.currentTarget as HTMLSelectElement).value;
    if (!isLocale(value)) return;
    updateSettings(app, { locale: value });
    render(app, value, sheet);
    if (measureMode.isActive) measureMode.render();
  });
  byId('btn-about', HTMLButtonElement).addEventListener('click', showAbout);
  byId('btn-menu', HTMLButtonElement).addEventListener('click', () => (sheet.isOpen ? sheet.close() : void sheet.open()));
  byId('btn-locate', HTMLButtonElement).addEventListener('click', () => void onLocate(app));
  byId('btn-record', HTMLButtonElement).addEventListener('click', () => void onRecordToggle(app));
  byId('btn-waypoint', HTMLButtonElement).addEventListener('click', () => void openWaypointEditor(app));
  byId('btn-measure', HTMLButtonElement).addEventListener('click', () => {
    sheet.close();
    if (measureMode.isActive) measureMode.stop();
    else measureMode.start();
  });
}

void boot();
