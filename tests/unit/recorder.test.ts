import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import type { PluginListenerHandle } from '@capacitor/core';
import type {
  BgLocationPlugin,
  Fix,
  JournalFix,
  LiveFix,
  LocationPermissionStatus,
  RecordingStatus,
  StartOptions,
} from '../../src/core/platform/location';
import { openAppDb, type AppDatabase } from '../../src/core/storage/db';
import { Recorder } from '../../src/rec/recorder';
import { createTrack, getTrackPoints, listTracks } from '../../src/rec/trackRepo';

/** In-memory model of the native service: journal first, then (maybe) a live event. */
class FakeNative implements BgLocationPlugin {
  listeners = new Set<(fix: LiveFix) => void>();
  journal: JournalFix[] = [];
  trackId: string | null = null;
  active = false;
  running = false;
  failStart = false;
  failRead = false;
  /** Simulates a dead WebView: fixes are journaled but not delivered. */
  deliver = true;

  checkPermissions = async (): Promise<LocationPermissionStatus> => ({ location: 'granted', notifications: 'granted' });
  requestPermissions = this.checkPermissions;
  async start(o: StartOptions): Promise<void> {
    if (this.failStart) throw new Error('boom');
    this.trackId = o.trackId;
    this.journal = [];
    this.active = this.running = true;
  }
  async stop(): Promise<void> {
    this.active = this.running = false;
  }
  async getStatus(): Promise<RecordingStatus> {
    return { active: this.active && this.running, interrupted: this.active && !this.running, trackId: this.trackId };
  }
  async readJournal(o: { trackId: string; afterSeq: number; limit?: number }): Promise<{ fixes: JournalFix[] }> {
    if (this.failRead) throw new Error('io');
    return { fixes: o.trackId === this.trackId ? this.journal.filter((f) => f.seq > o.afterSeq).slice(0, o.limit) : [] };
  }
  async clearJournal(o: { trackId: string }): Promise<void> {
    if (this.active && this.running) throw new Error('active');
    if (o.trackId === this.trackId) {
      this.trackId = null;
      this.journal = [];
    }
  }
  async addListener(_e: 'fix', l: (fix: LiveFix) => void): Promise<PluginListenerHandle> {
    this.listeners.add(l);
    return { remove: async () => void this.listeners.delete(l) };
  }
  gps(fix: Fix): void {
    if (!this.running || !this.trackId) return;
    const j: JournalFix = { ...fix, seq: this.journal.length + 1 };
    this.journal.push(j);
    if (this.deliver) for (const l of this.listeners) l({ ...j, trackId: this.trackId });
  }
}

let n = 0;
const params = { trackName: 'T', notificationTitle: 'x', notificationText: 'y' };
// ~11 m north per step, 10 s apart: always accepted by the filter
const step = (i: number): Fix => ({ lat: 44 + i * 0.0001, lon: 16, t: 1_000_000 + i * 10_000, acc: 5 });
const setup = async () => {
  const db = await openAppDb(`rec-${++n}`);
  const native = new FakeNative();
  const errors: unknown[] = [];
  const recorder = (d: AppDatabase = db) =>
    new Recorder({ db: d, location: native, onFix: () => undefined, onError: (e) => errors.push(e) });
  return { db, native, errors, recorder };
};
const times = async (db: AppDatabase, id: string) => (await getTrackPoints(db, id)).map((p) => p.t);

describe('Recorder', () => {
  it('persists live fixes, drops bad ones, clears journal on stop', async () => {
    const { db, native, recorder } = await setup();
    const rec = recorder();
    await rec.start(params);
    native.gps(step(0));
    native.gps({ ...step(1), acc: 500 }); // inaccurate
    native.gps({ ...step(1), t: step(0).t }); // replayed timestamp
    native.gps(step(2));
    await rec.stop();

    const [track] = await listTracks(db);
    expect(await times(db, track!.id)).toEqual([step(0).t, step(2).t]);
    expect((await db.get('tracks', track!.id))?.journalSeq).toBe(4);
    expect(native.trackId).toBeNull();
    expect(native.listeners.size).toBe(0);
  });

  it('fills a gap of missed live events from the journal', async () => {
    const { db, native, recorder } = await setup();
    const rec = recorder();
    await rec.start(params);
    native.gps(step(0));
    native.deliver = false;
    native.gps(step(1));
    native.gps(step(2));
    native.deliver = true;
    native.gps(step(3)); // seq 4 after 1 → drain
    await vi.waitFor(async () => expect(await times(db, rec.currentTrackId!)).toEqual([0, 1, 2, 3].map((i) => step(i).t)));
    await rec.stop();
  });

  it('resumes an active recording after WebView death and replays the backlog once', async () => {
    const { db, native, recorder } = await setup();
    const first = recorder();
    await first.start(params);
    const trackId = first.currentTrackId!;
    native.gps(step(0));
    await vi.waitFor(async () => expect(await times(db, trackId)).toHaveLength(1));
    // WebView dies: JS listeners gone, service keeps journaling
    native.listeners.clear();
    native.gps(step(1));
    native.gps(step(2));

    const second = recorder();
    expect(await second.resume()).toEqual({ kind: 'resumed', trackId, replayed: 2 });
    native.gps(step(3));
    await vi.waitFor(async () => expect(await times(db, trackId)).toEqual([0, 1, 2, 3].map((i) => step(i).t)));
    await second.stop();
    expect(await times(db, trackId)).toHaveLength(4);
  });

  it('recovers an interrupted recording (service killed) and finalises it', async () => {
    const { db, native, recorder } = await setup();
    const first = recorder();
    await first.start(params);
    const trackId = first.currentTrackId!;
    native.deliver = false;
    native.gps(step(0));
    native.gps(step(1));
    native.running = false; // reboot / force stop

    const outcome = await recorder().resume();
    expect(outcome).toEqual({ kind: 'recovered', trackId, replayed: 2, interrupted: true });
    expect(await times(db, trackId)).toHaveLength(2);
    expect(native.active).toBe(false);
    expect(native.trackId).toBeNull();
  });

  it('resume is idempotent: replaying already-stored seqs writes nothing twice', async () => {
    const { db, native } = await setup();
    const track = await createTrack(db, 'X');
    native.trackId = track.id;
    native.journal = [0, 1, 2].map((i) => ({ ...step(i), seq: i + 1 }));
    const outcome = await new Recorder({ db, location: native, onFix: () => undefined, onError: () => undefined }).resume();
    expect(outcome).toMatchObject({ kind: 'recovered', replayed: 3, interrupted: false });
    // journal "reappears" (e.g. clearJournal crashed before deleting)
    native.trackId = track.id;
    native.journal = [0, 1, 2].map((i) => ({ ...step(i), seq: i + 1 }));
    await new Recorder({ db, location: native, onFix: () => undefined, onError: () => undefined }).resume();
    expect(await times(db, track.id)).toHaveLength(3);
  });

  it('keeps the journal when draining fails on stop', async () => {
    const { native, recorder } = await setup();
    const rec = recorder();
    await rec.start(params);
    const trackId = rec.currentTrackId!;
    native.deliver = false;
    native.gps(step(0));
    native.failRead = true;
    await expect(rec.stop()).rejects.toThrow('io');
    expect(native.trackId).toBe(trackId);
    expect(native.journal).toHaveLength(1);
  });

  it('cleans up when the native start fails', async () => {
    const { db, native, recorder } = await setup();
    native.failStart = true;
    const rec = recorder();
    await expect(rec.start(params)).rejects.toThrow('boom');
    expect(rec.isRecording).toBe(false);
    expect(native.listeners.size).toBe(0);
    expect(await listTracks(db)).toEqual([]);
  });

  it('nothing to resume', async () => {
    const { recorder } = await setup();
    expect(await recorder().resume()).toEqual({ kind: 'none' });
  });
});
