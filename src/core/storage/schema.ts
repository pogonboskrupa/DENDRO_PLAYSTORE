import type { DBSchema } from 'idb';

export interface Track {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

export interface TrackPoint {
  readonly trackId: string;
  /** Epoch ms of the GPS fix. */
  readonly t: number;
  readonly lat: number;
  readonly lon: number;
  readonly ele?: number;
  /** Horizontal accuracy in metres. */
  readonly acc?: number;
}

export interface Waypoint {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  readonly ele?: number;
  readonly name: string;
  readonly note: string;
  readonly createdAt: number;
}

export type MetaKey = 'lastBackupAt' | 'installedAt';

export interface AppDb extends DBSchema {
  tracks: { key: string; value: Track; indexes: { byUpdated: number } };
  trackPoints: {
    key: number;
    value: TrackPoint;
    indexes: { byTrackTime: [string, number] };
  };
  waypoints: { key: string; value: Waypoint; indexes: { byCreated: number } };
  meta: { key: MetaKey; value: number };
}
