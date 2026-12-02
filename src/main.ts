import './ui/styles.css';
import { APP_NAME } from './config/app';
import { createTranslator, detectLocale, isLocale, isMessageKey, type Locale, type Translator } from './core/i18n';
import { BgLocation, getCurrentFix } from './core/platform/location';
import { openAppDb, requestPersistence, type AppDatabase } from './core/storage/db';
import { loadSettings, safeLocalStorage, saveSettings, type Settings } from './core/storage/settings';
import { createMap, type MapView } from './map/map';
import { Recorder } from './rec/recorder';
import { getTrackPoints } from './rec/trackRepo';
import { showAbout, showLocationDisclosure } from './ui/dialogs';
import { applyTranslations, byId, toast } from './ui/dom';

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

interface App {
  settings: Settings;
  t: Translator;
  readonly view: MapView;
  recorder: Recorder | null;
}

function updateSettings(app: App, patch: Partial<Settings>): void {
  app.settings = { ...app.settings, ...patch };
  saveSettings(safeLocalStorage(), app.settings);
}

function render(app: App, locale: Locale): void {
  app.t = createTranslator(locale);
  document.documentElement.lang = locale;
  applyTranslations(document, (k) => (isMessageKey(k) ? app.t(k) : k));
  byId('disclosure-body', HTMLParagraphElement).textContent = app.t('disclosure.location.body', { app: APP_NAME });
  byId('app-version', HTMLElement).textContent = `v${__APP_VERSION__}`;
  byId('sel-locale', HTMLSelectElement).value = locale;
  syncRecordButton(app);
}

function syncRecordButton(app: App): void {
  const btn = byId('btn-record', HTMLButtonElement);
  const on = app.recorder?.isRecording ?? false;
  btn.setAttribute('aria-pressed', String(on));
  btn.textContent = app.t(on ? 'rec.stop' : 'rec.start');
  btn.disabled = app.recorder === null;
}

/** Disclosure → OS permission. Returns false if the user declined either step. */
async function ensureLocationConsent(app: App): Promise<boolean> {
  if (!app.settings.locationDisclosureAccepted) {
    if (!(await showLocationDisclosure())) return false;
    updateSettings(app, { locationDisclosureAccepted: true });
  }
  const status = await BgLocation.requestPermissions();
  return status.location === 'granted';
}

async function onLocate(app: App): Promise<void> {
  if (!(await ensureLocationConsent(app))) return;
  toast(app.t('map.locating'), 2000);
  try {
    app.view.showFix(await getCurrentFix());
  } catch (err) {
    toast(app.t('map.locationError', { reason: errorMessage(err) }));
  }
}

async function onRecordToggle(app: App): Promise<void> {
  const recorder = app.recorder;
  if (!recorder) return;
  const btn = byId('btn-record', HTMLButtonElement);
  btn.disabled = true;
  try {
    if (recorder.isRecording) {
      await recorder.stop();
    } else if (await ensureLocationConsent(app)) {
      app.view.setTrack([]);
      await recorder.start({
        trackName: app.t('rec.trackName', { date: new Date().toLocaleString() }),
        notificationTitle: app.t('rec.notificationTitle'),
        notificationText: app.t('rec.notificationText'),
      });
    } else {
      toast(app.t('rec.permissionDenied'));
    }
  } catch (err) {
    toast(app.t('map.locationError', { reason: errorMessage(err) }));
  } finally {
    syncRecordButton(app);
  }
}

/** Syncs the native journal into IndexedDB before anything else can touch the recorder. */
async function resumeRecording(app: App, db: AppDatabase): Promise<void> {
  const recorder = app.recorder;
  if (!recorder) return;
  try {
    const outcome = await recorder.resume();
    if (outcome.kind === 'none') return;
    const points = await getTrackPoints(db, outcome.trackId);
    app.view.setTrack(points.map((p) => [p.lat, p.lon]));
    if (outcome.kind === 'resumed') toast(app.t('rec.resumed', { count: outcome.replayed }));
    else if (outcome.interrupted) toast(app.t('rec.recovered', { count: outcome.replayed }));
  } catch (err) {
    toast(app.t('rec.resumeError', { reason: errorMessage(err) }));
  } finally {
    syncRecordButton(app);
  }
}

async function boot(): Promise<void> {
  const settings = loadSettings(safeLocalStorage());
  const locale = settings.locale ?? detectLocale(navigator.languages);
  const t = createTranslator(locale);

  // The map must come up even if storage fails: viewing works without persistence.
  const view = createMap(byId('map', HTMLElement), t('map.attribution.none'));

  let db: AppDatabase | null = null;
  try {
    db = await openAppDb();
    void requestPersistence();
  } catch (err) {
    console.error(err);
    const banner = byId('banner', HTMLDivElement);
    banner.textContent = t('app.storageError');
    banner.hidden = false;
  }

  const app: App = { settings, t, view, recorder: null };
  app.recorder = db
    ? new Recorder({
        db,
        location: BgLocation,
        onFix: (fix) => view.extendTrack([fix.lat, fix.lon]),
        onError: (err) => toast(app.t('rec.saveError', { reason: errorMessage(err) })),
        onPauseChange: (paused) => {
          if (paused) toast(app.t('rec.paused'));
        },
      })
    : null;

  render(app, locale);

  byId('sel-locale', HTMLSelectElement).addEventListener('change', (e) => {
    const value = (e.currentTarget as HTMLSelectElement).value;
    if (!isLocale(value)) return;
    updateSettings(app, { locale: value });
    render(app, value);
  });
  if (app.recorder && db) await resumeRecording(app, db);

  byId('btn-about', HTMLButtonElement).addEventListener('click', showAbout);
  byId('btn-locate', HTMLButtonElement).addEventListener('click', () => void onLocate(app));
  byId('btn-record', HTMLButtonElement).addEventListener('click', () => void onRecordToggle(app));
}

void boot();
