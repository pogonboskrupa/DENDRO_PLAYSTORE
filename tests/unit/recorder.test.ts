import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import type { PluginListenerHandle } from '@capacitor/core';
import type { BgLocationPlugin, Fix, LocationPermissionStatus } from '../../src/core/platform/location';
import { openAppDb } from '../../src/core/storage/db';
import { Recorder } from '../../src/rec/recorder';
import { getTrackPoints, listTracks } from '../../src/rec/trackRepo';

class FakeLocation implements BgLocationPlugin {
  listener: ((fix: Fix) => void) | null = null;
  running = false;
  failStart = false;

  checkPermissions = async (): Promise<LocationPermissionStatus> => ({ location: 'granted', notifications: 'granted' });
  requestPermissions = this.checkPermissions;
  async start(): Promise<void> {
    if (this.failStart) throw new Error('boom');
    this.running = true;
  }
  async stop(): Promise<void> {
    this.running = false;
  }
  async addListener(_e: 'fix', l: (fix: Fix) => void): Promise<PluginListenerHandle> {
    this.listener = l;
    return { remove: async () => void (this.listener = null) };
  }
  emit(fix: Fix): void {
    this.listener?.(fix);
  }
}

let n = 0;
const params = { trackName: 'T', notificationTitle: 'x', notificationText: 'y' };

describe('Recorder', () => {
  it('persists accepted fixes in order and drops bad ones', async () => {
    const db = await openAppDb(`rec-${++n}`);
    const loc = new FakeLocation();
    const seen: Fix[] = [];
    const rec = new Recorder({ db, location: loc, onFix: (f) => seen.push(f), onError: (e) => { throw e; } });

    await rec.start(params);
    expect(rec.isRecording).toBe(true);
    expect(loc.running).toBe(true);
    loc.emit({ lat: 44, lon: 16, t: 1000, acc: 5 });
    loc.emit({ lat: 44.001, lon: 16, t: 2000, acc: 500 }); // inaccurate
    loc.emit({ lat: 44.001, lon: 16, t: 1000, acc: 5 }); // replay
    loc.emit({ lat: 44.001, lon: 16, t: 30_000, acc: 5 });
    await rec.stop();

    expect(loc.running).toBe(false);
    expect(loc.listener).toBeNull();
    const [track] = await listTracks(db);
    expect(track).toBeDefined();
    expect((await getTrackPoints(db, track!.id)).map((p) => p.t)).toEqual([1000, 30_000]);
    expect(seen).toHaveLength(2);
    db.close();
  });

  it('cleans up when the native start fails', async () => {
    const db = await openAppDb(`rec-${++n}`);
    const loc = new FakeLocation();
    loc.failStart = true;
    const rec = new Recorder({ db, location: loc, onFix: () => undefined, onError: () => undefined });

    await expect(rec.start(params)).rejects.toThrow('boom');
    expect(rec.isRecording).toBe(false);
    expect(loc.listener).toBeNull();
    expect(await listTracks(db)).toEqual([]);
    db.close();
  });
});
