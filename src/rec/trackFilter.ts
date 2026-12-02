import { distanceM } from '../geo/geo';
import type { Fix } from '../core/platform/location';

export interface TrackFilterOptions {
  /** Fixes with worse horizontal accuracy (m) are dropped. */
  readonly maxAccuracyM: number;
  /** Implied speed above this (m/s) from the last accepted fix is a GPS spike. 40 m/s ≈ 144 km/h. */
  readonly maxSpeedMps: number;
  /** Minimum movement before a new point is stored; scaled up by the fix's own accuracy. */
  readonly minStepM: number;
  /** No accepted movement for this long → paused. */
  readonly pauseAfterMs: number;
}

export const DEFAULT_TRACK_FILTER: TrackFilterOptions = {
  maxAccuracyM: 50,
  maxSpeedMps: 40,
  minStepM: 3,
  pauseAfterMs: 60_000,
};

export type RejectReason = 'invalid' | 'inaccurate' | 'stale' | 'spike' | 'jitter';
export type FilterResult =
  | { readonly accept: true; readonly resumed: boolean }
  | { readonly accept: false; readonly reason: RejectReason; readonly paused: boolean };

/**
 * Online filter between GPS and storage. Raw stationary noise is the main cause of "hairball"
 * tracks and inflated distance in forest canopy; dropping sub-accuracy steps fixes both.
 * Stateful on purpose: one instance per recording session.
 */
export class TrackFilter {
  private last: Fix | null = null;
  private lastMoveT: number | null = null;
  private paused = false;

  constructor(private readonly opts: TrackFilterOptions = DEFAULT_TRACK_FILTER) {}

  get isPaused(): boolean {
    return this.paused;
  }

  /** Seeds the filter with the last stored fix (e.g. after recovery). */
  seed(fix: Fix): void {
    this.last = fix;
    this.lastMoveT = fix.t;
  }

  push(fix: Fix): FilterResult {
    const reject = (reason: RejectReason): FilterResult => {
      if (this.lastMoveT !== null && fix.t - this.lastMoveT >= this.opts.pauseAfterMs) this.paused = true;
      return { accept: false, reason, paused: this.paused };
    };

    if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon) || Math.abs(fix.lat) > 90 || Math.abs(fix.lon) > 180) {
      return { accept: false, reason: 'invalid', paused: this.paused };
    }
    if (fix.acc !== undefined && fix.acc > this.opts.maxAccuracyM) return reject('inaccurate');

    const prev = this.last;
    if (prev) {
      // Out-of-order or duplicate timestamps: provider replayed a cached fix.
      if (fix.t <= prev.t) return reject('stale');
      const d = distanceM(prev, fix);
      if (d / ((fix.t - prev.t) / 1000) > this.opts.maxSpeedMps) return reject('spike');
      const threshold = Math.max(this.opts.minStepM, (fix.acc ?? 0) * 0.5);
      if (d < threshold) return reject('jitter');
    }

    const resumed = this.paused;
    this.paused = false;
    this.last = fix;
    this.lastMoveT = fix.t;
    return { accept: true, resumed };
  }
}
