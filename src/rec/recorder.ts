import type { PluginListenerHandle } from '@capacitor/core';
import type { AppDatabase } from '../core/storage/db';
import type { BgLocationPlugin, Fix } from '../core/platform/location';
import { TrackFilter } from './trackFilter';
import { appendFix, createTrack } from './trackRepo';

export interface RecorderDeps {
  readonly db: AppDatabase;
  readonly location: BgLocationPlugin;
  readonly onFix: (fix: Fix) => void;
  readonly onError: (err: unknown) => void;
}

export interface StartParams {
  readonly trackName: string;
  readonly notificationTitle: string;
  readonly notificationText: string;
}

export class Recorder {
  private listener: PluginListenerHandle | null = null;
  private trackId: string | null = null;
  private filter = new TrackFilter();
  // Serialises writes so points land in arrival order even if IndexedDB is slow.
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly deps: RecorderDeps) {}

  get isRecording(): boolean {
    return this.trackId !== null;
  }

  async start(params: StartParams): Promise<void> {
    if (this.isRecording) return;
    const track = await createTrack(this.deps.db, params.trackName);
    this.trackId = track.id;
    this.filter = new TrackFilter();
    try {
      this.listener = await this.deps.location.addListener('fix', (fix) => this.handle(fix));
      await this.deps.location.start({
        minIntervalMs: 1000,
        minDistanceM: 0,
        notificationTitle: params.notificationTitle,
        notificationText: params.notificationText,
      });
    } catch (err) {
      await this.stop();
      // No point was written yet; don't leave an empty track behind.
      await this.deps.db.delete('tracks', track.id).catch(() => undefined);
      throw err;
    }
  }

  async stop(): Promise<void> {
    this.trackId = null;
    await this.listener?.remove();
    this.listener = null;
    await this.deps.location.stop();
    await this.queue;
  }

  private handle(fix: Fix): void {
    const trackId = this.trackId;
    if (!trackId || !this.filter.push(fix).accept) return;
    this.deps.onFix(fix);
    this.queue = this.queue
      .then(() => appendFix(this.deps.db, trackId, fix))
      .catch((err: unknown) => this.deps.onError(err));
  }
}
