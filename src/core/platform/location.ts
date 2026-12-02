import { registerPlugin, WebPlugin, type PermissionState, type PluginListenerHandle } from '@capacitor/core';

export interface Fix {
  readonly lat: number;
  readonly lon: number;
  /** Epoch ms of the fix (device clock from the GNSS fix, not arrival time). */
  readonly t: number;
  readonly acc?: number;
  readonly ele?: number;
}

export interface LocationPermissionStatus {
  readonly location: PermissionState;
  /** Android 13+: without it the foreground-service notification is hidden, not blocked. */
  readonly notifications: PermissionState;
}

export interface StartOptions {
  readonly minIntervalMs: number;
  readonly minDistanceM: number;
  readonly notificationTitle: string;
  readonly notificationText: string;
}

/**
 * Native: foreground service (foregroundServiceType="location") so recording survives a locked
 * screen WITHOUT ACCESS_BACKGROUND_LOCATION. Web: navigator.geolocation, for dev/e2e only.
 */
export interface BgLocationPlugin {
  checkPermissions(): Promise<LocationPermissionStatus>;
  requestPermissions(): Promise<LocationPermissionStatus>;
  start(options: StartOptions): Promise<void>;
  stop(): Promise<void>;
  addListener(event: 'fix', listener: (fix: Fix) => void): Promise<PluginListenerHandle>;
}

export const toFix = (p: GeolocationPosition): Fix => ({
  lat: p.coords.latitude,
  lon: p.coords.longitude,
  t: p.timestamp,
  acc: p.coords.accuracy,
  ...(p.coords.altitude !== null ? { ele: p.coords.altitude } : {}),
});

class BgLocationWeb extends WebPlugin implements BgLocationPlugin {
  private watchId: number | null = null;

  async checkPermissions(): Promise<LocationPermissionStatus> {
    try {
      const res = await navigator.permissions.query({ name: 'geolocation' });
      return { location: res.state, notifications: 'granted' };
    } catch {
      return { location: 'prompt', notifications: 'granted' };
    }
  }

  async requestPermissions(): Promise<LocationPermissionStatus> {
    // The browser prompts on first geolocation use; nothing to request up front.
    return this.checkPermissions();
  }

  async start(options: StartOptions): Promise<void> {
    if (this.watchId !== null) return;
    if (!('geolocation' in navigator)) throw this.unavailable('Geolocation not supported');
    this.watchId = navigator.geolocation.watchPosition(
      (p) => this.notifyListeners('fix', toFix(p)),
      () => undefined,
      { enableHighAccuracy: true, maximumAge: options.minIntervalMs },
    );
  }

  async stop(): Promise<void> {
    if (this.watchId !== null) navigator.geolocation.clearWatch(this.watchId);
    this.watchId = null;
  }
}

export const BgLocation = registerPlugin<BgLocationPlugin>('BgLocation', {
  web: () => new BgLocationWeb(),
});

export function getCurrentFix(timeoutMs = 20_000): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Geolocation not supported'));
      return;
    }
    navigator.geolocation.getCurrentPosition((p) => resolve(toFix(p)), (e) => reject(new Error(e.message)), {
      enableHighAccuracy: true,
      timeout: timeoutMs,
      maximumAge: 10_000,
    });
  });
}
