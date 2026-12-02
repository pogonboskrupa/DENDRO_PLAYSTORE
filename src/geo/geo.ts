/** Spherical-earth geometry. Mean radius (IUGG) keeps errors < 0.5 % at BiH latitudes. */
export const EARTH_RADIUS_M = 6_371_008.8;

export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

const rad = (deg: number): number => (deg * Math.PI) / 180;

export function distanceM(a: LatLon, b: LatLon): number {
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function pathLengthM(points: readonly LatLon[]): number {
  let sum = 0;
  for (let i = 1; i < points.length; i++) sum += distanceM(points[i - 1]!, points[i]!);
  return sum;
}

/**
 * Area of a simple polygon on the sphere (Chamberlain & Duquette 2007, same as turf/area).
 * The ring may be open or closed; orientation does not matter.
 */
export function polygonAreaM2(ring: readonly LatLon[]): number {
  const pts = ring.length > 1 && sameLatLon(ring[0]!, ring[ring.length - 1]!) ? ring.slice(0, -1) : ring;
  if (pts.length < 3) return 0;
  let total = 0;
  for (let i = 0; i < pts.length; i++) {
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % pts.length]!;
    const p3 = pts[(i + 2) % pts.length]!;
    total += (rad(p3.lon) - rad(p1.lon)) * Math.sin(rad(p2.lat));
  }
  return Math.abs((total * EARTH_RADIUS_M * EARTH_RADIUS_M) / 2);
}

const sameLatLon = (a: LatLon, b: LatLon): boolean => a.lat === b.lat && a.lon === b.lon;

export function slopePercent(horizontalM: number, deltaEleM: number): number {
  return horizontalM > 0 ? (deltaEleM / horizontalM) * 100 : 0;
}

export function slopeDegrees(horizontalM: number, deltaEleM: number): number {
  return horizontalM > 0 ? (Math.atan2(deltaEleM, horizontalM) * 180) / Math.PI : 0;
}

/** Initial bearing a→b in degrees [0, 360). */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const y = Math.sin(rad(b.lon - a.lon)) * Math.cos(rad(b.lat));
  const x = Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) - Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export function formatDistance(m: number): string {
  return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(m < 10_000 ? 2 : 1)} km`;
}

export function formatArea(m2: number): string {
  if (m2 < 10_000) return `${Math.round(m2)} m²`;
  if (m2 < 10_000_000) return `${(m2 / 10_000).toFixed(m2 < 1_000_000 ? 2 : 1)} ha`;
  return `${(m2 / 1_000_000).toFixed(1)} km²`;
}
