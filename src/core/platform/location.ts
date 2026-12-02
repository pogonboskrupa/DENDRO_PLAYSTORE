import { registerPlugin, WebPlugin, type PermissionState, type PluginListenerHandle } from '@capacitor/core';

export interface Fix {
  readonly lat: number;
  readonly lon: number;
  /** Epoch ms of the fix (device clock from the GNSS fix, not arrival time). */
  readonly t: number;
  readonly acc?: number;
  readonly ele?: number;
}

/** A fix as persisted in the native journal. seq is gap-free and monotonic per track. */
export interface JournalFix extends Fix {
  readonly seq: number;
}

export interface LiveFix extends JournalFix {
  readonly trackId: string;
}

export interface LocationPermissionStatus {
  readonly location: PermissionState;
  /** Android 13+: without it the foreground-service notification is hidden, not blocked. */
  readonly notifications: PermissionState;
}

export interface StartOptions {
  readonly trackId: string;
  readonly minIntervalMs: number;
  readonly minDistanceM: number;
  readonly notificationTitle: string;
  readonly notificationText: string;
}

export interface RecordingStatus {
  /** Service is recording right now. */
  readonly active: boolean;
  /** A recording was in progress but the service is gone (reboot, force-stop). */
  readonly interrupted: boolean;
  /** Track whose journal may hold fixes not yet in IndexedDB. */
  readonly trackId: string | null;
}

/**
 * Native: foreground service (foregroundServiceType="location") writing every fix to an on-disk
 * journal before notifying JS, so nothing is lost while the WebView is dead.
 * Web: navigator.geolocation + localStorage journal, for dev and e2e only.
 */
export interface BgLocationPlugin {
  checkPermissions(): Promise<LocationPermissionStatus>;
  requestPermissions(): Promise<LocationPermissionStatus>;
  start(options: StartOptions): Promise<void>;
  stop(): Promise<void>;
  getStatus(): Promise<RecordingStatus>;
  readJournal(options: { trackId: string; afterSeq: number; limit?: number }): Promise<{ fixes: JournalFix[] }>;
  clearJournal(options: { trackId: string }): Promise<void>;
  addListener(event: 'fix', listener: (fix: LiveFix) => void): Promise<PluginListenerHandle>;
}

export const toFix = (p: GeolocationPosition): Fix => ({
  lat: p.coords.latitude,
  lon: p.coords.longitude,
  t: p.timestamp,
  acc: p.coords.accuracy,
  ...(p.coords.altitude !== null ? { ele: p.coords.altitude } : {}),
});

const WEB_KEY = 'bih-sumar.dev.bglocation';

interface WebState {
  active: boolean;
  trackId: string | null;
  journal: JournalFix[];
}

/** Mirrors the native semantics, incl. "interrupted" after a reload (= process death). */
class BgLocationWeb extends WebPlugin implements BgLocationPlugin {
  private watchId: number | null = null;

  private load(): WebState {
    try {
      const raw = localStorage.getItem(WEB_KEY);
      const s = raw ? (JSON.parse(raw) as Partial<WebState>) : {};
      return { active: s.active === true, trackId: s.trackId ?? null, journal: Array.isArray(s.journal) ? s.journal : [] };
    } catch {
      return { active: false, trackId: null, journal: [] };
    }
  }

  private save(s: WebState): void {
    try {
      localStorage.setItem(WEB_KEY, JSON.stringify(s));
    } catch {
      // dev-only fallback; ignore quota errors
    }
  }

  async checkPermissions(): Promise<LocationPermissionStatus> {
    try {
      const res = await navigator.permissions.query({ name: 'geolocation' });
      return { location: res.state, notifications: 'granted' };
    } catch {
      return { location: 'prompt', notifications: 'granted' };
    }
  }

  async requestPermissions(): Promise<LocationPermissionStatus> {
    return this.checkPermissions();
  }

  async start(options: StartOptions): Promise<void> {
    if (this.watchId !== null) return;
    if (!('geolocation' in navigator)) throw this.unavailable('Geolocation not supported');
    this.save({ active: true, trackId: options.trackId, journal: [] });
    this.watchId = navigator.geolocation.watchPosition(
      (p) => {
        const s = this.load();
        if (!s.active || !s.trackId) return;
        const fix: JournalFix = { ...toFix(p), seq: (s.journal[s.journal.length - 1]?.seq ?? 0) + 1 };
        s.journal.push(fix);
        this.save(s);
        this.notifyListeners('fix', { ...fix, trackId: s.trackId });
      },
      () => undefined,
      { enableHighAccuracy: true, maximumAge: options.minIntervalMs },
    );
  }

  async stop(): Promise<void> {
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
    this.save({ ...this.load(), active: false });
  }

  async getStatus(): Promise<RecordingStatus> {
    const s = this.load();
    const running = this.watchId !== null;
    return { active: s.active && running, interrupted: s.active && !running, trackId: s.trackId };
  }

  async readJournal(o: { trackId: string; afterSeq: number; limit?: number }): Promise<{ fixes: JournalFix[] }> {
    const s = this.load();
    if (s.trackId !== o.trackId) return { fixes: [] };
    return { fixes: s.journal.filter((f) => f.seq > o.afterSeq).slice(0, o.limit ?? 5000) };
  }

  async clearJournal(o: { trackId: string }): Promise<void> {
    const s = this.load();
    if (s.active && s.trackId === o.trackId && this.watchId !== null) throw new Error('Recording still active');
    if (s.trackId === o.trackId) this.save({ active: false, trackId: null, journal: [] });
  }
}

export const BgLocation = registerPlugin<BgLocationPlugin>('BgLocation', {
  web: () => new BgLocationWeb(),
});

/** Carries a stable code so the UI can show a translated message. */
export class LocationError extends Error {
  constructor(readonly code: 'GEO_DENIED' | 'GEO_UNAVAILABLE' | 'GEO_TIMEOUT') {
    super(code);
    this.name = 'LocationError';
  }
}

export function getCurrentFix(timeoutMs = 20_000): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new LocationError('GEO_UNAVAILABLE'));
      return;
    }
    const codes = { 1: 'GEO_DENIED', 2: 'GEO_UNAVAILABLE', 3: 'GEO_TIMEOUT' } as const;
    navigator.geolocation.getCurrentPosition((p) => resolve(toFix(p)), (e) => reject(new LocationError(codes[e.code as 1 | 2 | 3] ?? 'GEO_UNAVAILABLE')), {
      enableHighAccuracy: true,
      timeout: timeoutMs,
      maximumAge: 10_000,
    });
  });
}
