export interface ProfilePoint {
  /** Cumulative distance in metres. */
  readonly d: number;
  readonly ele: number | null;
}

export interface ProfileGeometry {
  readonly path: string;
  readonly minEle: number;
  readonly maxEle: number;
  readonly totalM: number;
}

/**
 * Builds an SVG path for an elevation profile in a w×h box. Gaps (null elevation) break the
 * line instead of being interpolated, so missing DEM coverage is visible, not hidden.
 */
export function profileGeometry(points: readonly ProfilePoint[], w: number, h: number): ProfileGeometry | null {
  const valid = points.filter((p): p is ProfilePoint & { ele: number } => p.ele !== null);
  if (valid.length < 2) return null;
  const minEle = Math.min(...valid.map((p) => p.ele));
  const maxEle = Math.max(...valid.map((p) => p.ele));
  const totalM = points[points.length - 1]!.d || 1;
  // Pad flat profiles so a 2 m rise isn't drawn as a cliff.
  const span = Math.max(maxEle - minEle, 20);
  const base = minEle - (span - (maxEle - minEle)) / 2;
  const x = (d: number) => ((d / totalM) * w).toFixed(1);
  const y = (e: number) => (h - ((e - base) / span) * h).toFixed(1);
  let path = '';
  let pen = false;
  for (const p of points) {
    if (p.ele === null) {
      pen = false;
      continue;
    }
    path += `${pen ? 'L' : 'M'}${x(p.d)},${y(p.ele)}`;
    pen = true;
  }
  return { path, minEle, maxEle, totalM };
}
