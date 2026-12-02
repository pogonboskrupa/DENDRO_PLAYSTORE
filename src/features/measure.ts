import type { LatLonPoint, Measurement, MeasurementKind } from '../core/storage/schema';
import type { AppDatabase } from '../core/storage/db';
import { pathLengthM, polygonAreaM2 } from '../geo/geo';
import { newId } from '../rec/trackRepo';

export interface MeasureResult {
  readonly lengthM: number;
  /** Polygon perimeter including the closing edge. */
  readonly perimeterM: number;
  readonly areaM2: number;
}

export function measure(kind: MeasurementKind, pts: readonly LatLonPoint[]): MeasureResult {
  const lengthM = pathLengthM(pts);
  if (kind === 'line' || pts.length < 3) return { lengthM, perimeterM: lengthM, areaM2: 0 };
  return { lengthM, perimeterM: pathLengthM([...pts, pts[0]!]), areaM2: polygonAreaM2(pts) };
}

export const canSave = (kind: MeasurementKind, pts: readonly LatLonPoint[]): boolean =>
  pts.length >= (kind === 'polygon' ? 3 : 2);

export async function saveMeasurement(
  db: AppDatabase,
  kind: MeasurementKind,
  name: string,
  points: readonly LatLonPoint[],
  now = Date.now(),
): Promise<Measurement> {
  if (!canSave(kind, points)) throw new Error('Not enough points');
  const m: Measurement = { id: newId(), kind, name: name.trim().slice(0, 500), points: points.map((p) => ({ lat: p.lat, lon: p.lon })), createdAt: now };
  await db.put('measurements', m);
  return m;
}

/** Mean slope between first and last point from DEM elevations (or null). */
export function endToEndSlope(lengthM: number, startEle: number | null, endEle: number | null): number | null {
  if (startEle === null || endEle === null || lengthM <= 0) return null;
  return ((endEle - startEle) / lengthM) * 100;
}
