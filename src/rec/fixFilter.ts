import type { Fix } from '../core/platform/location';

export interface FilterOptions {
  /** Fixes with worse horizontal accuracy (m) are dropped. */
  readonly maxAccuracyM: number;
}

export const DEFAULT_FILTER: FilterOptions = { maxAccuracyM: 50 };

/** Rejects unusable fixes before they reach storage. Retrace/jitter smoothing comes in Phase 2. */
export function acceptFix(fix: Fix, prev: Fix | null, opts: FilterOptions = DEFAULT_FILTER): boolean {
  if (!Number.isFinite(fix.lat) || !Number.isFinite(fix.lon)) return false;
  if (Math.abs(fix.lat) > 90 || Math.abs(fix.lon) > 180) return false;
  if (fix.acc !== undefined && fix.acc > opts.maxAccuracyM) return false;
  // Out-of-order or duplicate timestamps happen when the provider replays a cached fix.
  if (prev && fix.t <= prev.t) return false;
  return true;
}
