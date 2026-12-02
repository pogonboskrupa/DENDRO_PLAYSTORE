import { distanceM } from '../geo/geo';

export interface StatPoint {
  readonly lat: number;
  readonly lon: number;
  readonly t: number;
  readonly ele?: number;
}

export interface TrackStats {
  readonly points: number;
  readonly lengthM: number;
  readonly durationMs: number;
  readonly movingMs: number;
  readonly ascentM: number;
  readonly descentM: number;
  readonly minEle: number | null;
  readonly maxEle: number | null;
}

/** Gaps longer than this (paused, signal lost) are not counted as moving time. */
const MAX_MOVING_GAP_MS = 60_000;
/** GPS altitude noise is ±5–10 m; count climbs only once they exceed this hysteresis. */
const ELE_HYSTERESIS_M = 5;

export function trackStats(points: readonly StatPoint[]): TrackStats {
  let lengthM = 0;
  let movingMs = 0;
  let ascentM = 0;
  let descentM = 0;
  let minEle: number | null = null;
  let maxEle: number | null = null;
  let eleRef: number | null = null;

  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    if (i > 0) {
      const prev = points[i - 1]!;
      lengthM += distanceM(prev, p);
      const dt = p.t - prev.t;
      if (dt > 0 && dt <= MAX_MOVING_GAP_MS) movingMs += dt;
    }
    if (p.ele !== undefined) {
      minEle = minEle === null ? p.ele : Math.min(minEle, p.ele);
      maxEle = maxEle === null ? p.ele : Math.max(maxEle, p.ele);
      if (eleRef === null) eleRef = p.ele;
      else if (p.ele - eleRef >= ELE_HYSTERESIS_M) {
        ascentM += p.ele - eleRef;
        eleRef = p.ele;
      } else if (eleRef - p.ele >= ELE_HYSTERESIS_M) {
        descentM += eleRef - p.ele;
        eleRef = p.ele;
      }
    }
  }

  const first = points[0];
  const last = points[points.length - 1];
  return {
    points: points.length,
    lengthM,
    durationMs: first && last ? last.t - first.t : 0,
    movingMs,
    ascentM,
    descentM,
    minEle,
    maxEle,
  };
}

/**
 * Accuracy-weighted moving average for display/export. Endpoints are kept exact so the track
 * still starts and ends where the user stood. Raw points stay in storage untouched.
 */
export function smoothPath<T extends StatPoint & { readonly acc?: number }>(points: readonly T[], radius = 2): T[] {
  if (points.length <= 2 || radius < 1) return [...points];
  return points.map((p, i) => {
    if (i === 0 || i === points.length - 1) return p;
    let wSum = 0;
    let lat = 0;
    let lon = 0;
    for (let j = Math.max(0, i - radius); j <= Math.min(points.length - 1, i + radius); j++) {
      const q = points[j]!;
      const w = 1 / Math.max(1, q.acc ?? 10) ** 2;
      wSum += w;
      lat += q.lat * w;
      lon += q.lon * w;
    }
    return { ...p, lat: lat / wSum, lon: lon / wSum };
  });
}
