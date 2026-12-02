import type { PluginListenerHandle } from '@capacitor/core';
import type { AppDatabase } from '../core/storage/db';
import type { BgLocationPlugin, Fix, JournalFix, LiveFix } from '../core/platform/location';
import { TrackFilter } from './trackFilter';
import { appendFix, createTrack, lastTrackPoint } from './trackRepo';

export interface RecorderDeps {
  readonly db: AppDatabase;
  readonly location: BgLocationPlugin;
  readonly onFix: (fix: Fix) => void;
  readonly onError: (err: unknown) => void;
  readonly onPauseChange?: (paused: boolean) => void;
}

export interface StartParams {
  readonly trackName: string;
  readonly notificationTitle: string;
  readonly notificationText: string;
}

/** none: nothing pending · resumed: still recording · recovered: journal synced after interruption/stop. */
export type ResumeOutcome =
  | { readonly kind: 'none' }
  | { readonly kind: 'resumed'; readonly trackId: string; readonly replayed: number }
  | { readonly kind: 'recovered'; readonly trackId: string; readonly replayed: number; readonly interrupted: boolean };

const JOURNAL_PAGE = 2000;

/**
 * Source of truth while recording is the native journal; IndexedDB is a projection of it.
 * Every fix goes through one serial queue: live fixes in order are applied directly, any seq
 * gap triggers a journal drain. That makes WebView death, missed events and replays harmless.
 */
export class Recorder {
  private listener: PluginListenerHandle | null = null;
  private trackId: string | null = null;
  private lastSeq = 0;
  private filter = new TrackFilter();
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: RecorderDeps) {}

  get isRecording(): boolean {
    return this.trackId !== null;
  }

  get currentTrackId(): string | null {
    return this.trackId;
  }

  get isPaused(): boolean {
    return this.filter.isPaused;
  }

  async start(params: StartParams): Promise<void> {
    if (this.isRecording) return;
    const track = await createTrack(this.deps.db, params.trackName);
    await this.attach(track.id, 0);
    try {
      await this.deps.location.start({
        trackId: track.id,
        minIntervalMs: 1000,
        minDistanceM: 0,
        notificationTitle: params.notificationTitle,
        notificationText: params.notificationText,
      });
    } catch (err) {
      await this.detach();
      await this.deps.location.stop().catch(() => undefined);
      // No point was written yet; don't leave an empty track behind.
      await this.deps.db.delete('tracks', track.id).catch(() => undefined);
      throw err;
    }
  }

  async stop(): Promise<void> {
    const trackId = this.trackId;
    if (!trackId) return;
    await this.deps.location.stop();
    try {
      await this.enqueue(() => this.drain(trackId));
    } finally {
      await this.detach();
    }
    // Only reached when every journal fix is in IndexedDB.
    await this.deps.location.clearJournal({ trackId });
  }

  /** Call once at boot, before the user can start a new recording. */
  async resume(): Promise<ResumeOutcome> {
    const status = await this.deps.location.getStatus();
    const trackId = status.trackId;
    if (!trackId) return { kind: 'none' };

    const track = await this.deps.db.get('tracks', trackId);
    if (!track) {
      // Journal without a track cannot be attributed; never happens unless the DB was wiped.
      if (!status.active) await this.deps.location.clearJournal({ trackId });
      return { kind: 'none' };
    }

    const from = track.journalSeq ?? 0;
    await this.attach(trackId, from);
    try {
      await this.enqueue(() => this.drain(trackId));
    } catch (err) {
      await this.detach();
      throw err;
    }
    const replayed = this.lastSeq - from;

    if (status.active) return { kind: 'resumed', trackId, replayed };

    if (status.interrupted) await this.deps.location.stop();
    await this.detach();
    await this.deps.location.clearJournal({ trackId });
    return { kind: 'recovered', trackId, replayed, interrupted: status.interrupted };
  }

  private async attach(trackId: string, fromSeq: number): Promise<void> {
    this.trackId = trackId;
    this.lastSeq = fromSeq;
    this.filter = new TrackFilter();
    const last = await lastTrackPoint(this.deps.db, trackId);
    if (last) this.filter.seed(last);
    this.listener = await this.deps.location.addListener('fix', (fix) => this.onLive(fix));
  }

  private async detach(): Promise<void> {
    this.trackId = null;
    await this.listener?.remove();
    this.listener = null;
    await this.queue;
  }

  private onLive(fix: LiveFix): void {
    if (fix.trackId !== this.trackId) return;
    const trackId = fix.trackId;
    this.enqueue(async () => {
      if (fix.seq <= this.lastSeq) return;
      if (fix.seq === this.lastSeq + 1) await this.apply(trackId, fix);
      else await this.drain(trackId);
    }).catch((err: unknown) => this.deps.onError(err));
  }

  /**
   * The returned promise rejects so stop()/resume() can refuse to clear the journal after a
   * failed drain (the journal is then the only copy). The chain itself never stays rejected.
   */
  private enqueue(task: () => Promise<void>): Promise<void> {
    const run = this.queue.then(task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async drain(trackId: string): Promise<void> {
    for (;;) {
      const { fixes } = await this.deps.location.readJournal({ trackId, afterSeq: this.lastSeq, limit: JOURNAL_PAGE });
      for (const fix of fixes) await this.apply(trackId, fix);
      if (fixes.length < JOURNAL_PAGE) return;
    }
  }

  private async apply(trackId: string, fix: JournalFix): Promise<void> {
    if (fix.seq <= this.lastSeq) return;
    const wasPaused = this.filter.isPaused;
    const result = this.filter.push(fix);
    if (result.accept) {
      const point: Fix = {
        lat: fix.lat,
        lon: fix.lon,
        t: fix.t,
        ...(fix.acc !== undefined ? { acc: fix.acc } : {}),
        ...(fix.ele !== undefined ? { ele: fix.ele } : {}),
      };
      await appendFix(this.deps.db, trackId, point, fix.seq);
      if (this.trackId === trackId) this.deps.onFix(point);
    }
    this.lastSeq = fix.seq;
    if (wasPaused !== this.filter.isPaused) this.deps.onPauseChange?.(this.filter.isPaused);
  }
}
