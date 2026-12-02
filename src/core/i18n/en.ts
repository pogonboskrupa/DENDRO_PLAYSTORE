import type { MessageKey } from './bs';

// Typed as a full Record so a missing translation is a compile error, not a runtime blank.
export const en: Record<MessageKey, string> = {
  'app.loading': 'Loading…',
  'app.storageError': 'Local storage is unavailable. Data will not be saved.',
  'map.attribution.none': 'No base map — import an offline map.',
  'map.locate': 'My location',
  'map.locating': 'Finding location…',
  'map.locationError': 'Location unavailable: {reason}',
  'menu.language': 'Language',
  'menu.about': 'About',
  'disclosure.location.title': 'Location access',
  'disclosure.location.body':
    '{app} uses your device location to show your position on the map and to record a track while recording is on, including when the screen is off. Location is stored only on this device and is never sent anywhere.',
  'disclosure.continue': 'Continue',
  'disclosure.cancel': 'Not now',
  'about.offline': 'Works offline. No account, no server, no analytics.',
  'about.disclaimer':
    'An aid only. GPS accuracy varies; this app does not replace official navigation or outdoor safety equipment.',
  'rec.start': 'Record track',
  'rec.stop': 'Stop recording',
  'rec.trackName': 'Track {date}',
  'rec.notificationTitle': 'Recording track',
  'rec.notificationText': 'Location is being recorded on this device.',
  'rec.permissionDenied': 'Recording needs location permission.',
  'rec.saveError': 'Point not saved: {reason}',
  'rec.resumed': 'Recording continues ({count} points recovered).',
  'rec.recovered': 'Recording was interrupted. Track saved ({count} points recovered).',
  'rec.paused': 'Paused — no movement',
  'rec.resumeError': 'Track recovery failed: {reason}',
  'common.close': 'Close',
};
