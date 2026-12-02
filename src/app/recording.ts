import { BgLocation, getCurrentFix, type Fix } from '../core/platform/location';
import { safeLocalStorage, saveSettings, type Settings } from '../core/storage/settings';
import { getTrackPoints } from '../rec/trackRepo';
import { showLocationDisclosure } from '../ui/dialogs';
import { byId, toast } from '../ui/dom';
import { describeError, type App } from './context';

export function updateSettings(app: App, patch: Partial<Settings>): void {
  app.settings = { ...app.settings, ...patch };
  saveSettings(safeLocalStorage(), app.settings);
}

export function syncRecordButton(app: App): void {
  const btn = byId('btn-record', HTMLButtonElement);
  const on = app.recorder.isRecording;
  btn.setAttribute('aria-pressed', String(on));
  btn.textContent = app.t(on ? 'rec.stop' : 'rec.start');
}

/** Disclosure → OS permission. Returns false if the user declined either step. */
export async function ensureLocationConsent(app: App): Promise<boolean> {
  if (!app.settings.locationDisclosureAccepted) {
    if (!(await showLocationDisclosure())) return false;
    updateSettings(app, { locationDisclosureAccepted: true });
  }
  const status = await BgLocation.requestPermissions();
  return status.location === 'granted';
}

let lastFix: Fix | null = null;
export const getLastFix = (): Fix | null => lastFix;
export const rememberFix = (fix: Fix): void => {
  lastFix = fix;
};

export async function onLocate(app: App): Promise<void> {
  if (!(await ensureLocationConsent(app))) return;
  toast(app.t('map.locating'), 2000);
  try {
    const fix = await getCurrentFix();
    rememberFix(fix);
    app.view.showFix(fix);
  } catch (err) {
    toast(app.t('map.locationError', { reason: describeError(app.t, err) }));
  }
}

export async function onRecordToggle(app: App): Promise<void> {
  const btn = byId('btn-record', HTMLButtonElement);
  btn.disabled = true;
  try {
    if (app.recorder.isRecording) {
      await app.recorder.stop();
      app.view.setLiveTrack([]);
      await app.refresh();
    } else if (await ensureLocationConsent(app)) {
      app.view.setLiveTrack([]);
      await app.recorder.start({
        trackName: app.t('rec.trackName', { date: new Date().toLocaleString(app.locale) }),
        notificationTitle: app.t('rec.notificationTitle'),
        notificationText: app.t('rec.notificationText'),
      });
    } else {
      toast(app.t('rec.permissionDenied'));
    }
  } catch (err) {
    toast(app.t('map.locationError', { reason: describeError(app.t, err) }));
  } finally {
    btn.disabled = false;
    syncRecordButton(app);
  }
}

/** Syncs the native journal into IndexedDB before anything else can touch the recorder. */
export async function resumeRecording(app: App): Promise<void> {
  try {
    const outcome = await app.recorder.resume();
    if (outcome.kind === 'none') return;
    const points = await getTrackPoints(app.db, outcome.trackId);
    if (outcome.kind === 'resumed') {
      app.view.setLiveTrack(points.map((p) => [p.lat, p.lon]));
      toast(app.t('rec.resumed', { count: outcome.replayed }));
    } else {
      app.view.showTrack(points);
      if (outcome.interrupted) toast(app.t('rec.recovered', { count: outcome.replayed }));
    }
  } catch (err) {
    toast(app.t('rec.resumeError', { reason: describeError(app.t, err) }));
  } finally {
    syncRecordButton(app);
  }
}
