import type { LatLonPoint, MeasurementKind } from '../core/storage/schema';

/** Format-independent export input, built from the DB by io/collect.ts. */
export interface ExportBundle {
  readonly name: string;
  readonly tracks: readonly ExportTrack[];
  readonly waypoints: readonly ExportWaypoint[];
  readonly measurements: readonly ExportMeasurement[];
}

export interface ExportTrack {
  readonly name: string;
  readonly points: readonly { lat: number; lon: number; t: number; ele?: number }[];
}

export interface ExportWaypoint {
  readonly name: string;
  readonly note: string;
  readonly lat: number;
  readonly lon: number;
  readonly t: number;
  readonly ele?: number;
}

export interface ExportMeasurement {
  readonly name: string;
  readonly kind: MeasurementKind;
  readonly points: readonly LatLonPoint[];
}

export const iso = (t: number): string => new Date(t).toISOString();
export const fixed = (n: number, d = 7): string => String(Number(n.toFixed(d)));
