import type { DBSchema } from 'idb';

export interface LatLonPoint {
  readonly lat: number;
  readonly lon: number;
}

export interface Track {
  readonly id: string;
  readonly name: string;
  readonly createdAt: number;
  readonly updatedAt: number;
  /** Highest native-journal seq persisted for this track (v2). */
  readonly journalSeq?: number;
  readonly note?: string;
}

export interface TrackPoint {
  readonly trackId: string;
  /** Epoch ms of the GPS fix (device clock from the GNSS fix, not arrival time). */
  readonly t: number;
  readonly lat: number;
  readonly lon: number;
  readonly ele?: number;
  /** Horizontal accuracy in metres. */
  readonly acc?: number;
  /** Native journal sequence number; unique per track (v2). */
  readonly seq?: number;
}

export interface Waypoint {
  readonly id: string;
  readonly lat: number;
  readonly lon: number;
  readonly ele?: number;
  readonly name: string;
  readonly note: string;
  readonly createdAt: number;
  /** Photo file names in the app's private photo dir (never base64 in the DB). */
  readonly photos?: readonly string[];
}

export type MeasurementKind = 'line' | 'polygon';

export interface Measurement {
  readonly id: string;
  readonly kind: MeasurementKind;
  readonly name: string;
  readonly points: readonly LatLonPoint[];
  readonly createdAt: number;
}

export interface ImportedLayer {
  readonly id: string;
  readonly name: string;
  readonly source: 'gpx' | 'kml' | 'kmz' | 'geojson';
  readonly createdAt: number;
  readonly visible: boolean;
  /** Normalised GeoJSON FeatureCollection, already validated. */
  readonly geojson: GeoJsonFeatureCollection;
}

export type OfflineMapKind = 'raster' | 'dem';
export type OfflineMapFormat = 'mbtiles' | 'sqlitedb';

export interface OfflineMap {
  readonly id: string;
  readonly name: string;
  readonly format: OfflineMapFormat;
  readonly kind: OfflineMapKind;
  readonly minZoom: number;
  readonly maxZoom: number;
  /** [west, south, east, north] */
  readonly bounds?: readonly [number, number, number, number];
  readonly attribution: string;
  readonly createdAt: number;
  readonly sizeBytes: number;
}

/** User-added online XYZ tile source. The URL is user data, never shipped in code. */
export interface OnlineMap {
  readonly id: string;
  readonly name: string;
  /** https URL with {z}/{x}/{y} (or {-y}); optional {s} subdomain placeholder. */
  readonly urlTemplate: string;
  readonly maxZoom: number;
  /** Characters substituted for {s}; default 'abc'. Google-style servers use '0123'. */
  readonly subdomains?: string;
  readonly attribution: string;
  readonly createdAt: number;
}

export type GeoJsonPosition = readonly number[];
export type GeoJsonGeometry =
  | { readonly type: 'Point'; readonly coordinates: GeoJsonPosition }
  | { readonly type: 'LineString'; readonly coordinates: readonly GeoJsonPosition[] }
  | { readonly type: 'Polygon'; readonly coordinates: readonly (readonly GeoJsonPosition[])[] }
  | { readonly type: 'MultiPoint'; readonly coordinates: readonly GeoJsonPosition[] }
  | { readonly type: 'MultiLineString'; readonly coordinates: readonly (readonly GeoJsonPosition[])[] }
  | { readonly type: 'MultiPolygon'; readonly coordinates: readonly (readonly (readonly GeoJsonPosition[])[])[] };

export interface GeoJsonFeature {
  readonly type: 'Feature';
  readonly geometry: GeoJsonGeometry;
  readonly properties: Readonly<Record<string, string | number | boolean | null>>;
}

export interface GeoJsonFeatureCollection {
  readonly type: 'FeatureCollection';
  readonly features: readonly GeoJsonFeature[];
}

export type MetaKey = 'lastBackupAt' | 'installedAt' | 'activeBaseMap' | 'activeDem' | 'tileCacheLimitMb';

export interface AppDb extends DBSchema {
  tracks: { key: string; value: Track; indexes: { byUpdated: number } };
  trackPoints: {
    key: number;
    value: TrackPoint;
    indexes: { byTrackTime: [string, number]; byTrackSeq: [string, number] };
  };
  waypoints: { key: string; value: Waypoint; indexes: { byCreated: number } };
  measurements: { key: string; value: Measurement; indexes: { byCreated: number } };
  layers: { key: string; value: ImportedLayer };
  maps: { key: string; value: OfflineMap };
  onlineMaps: { key: string; value: OnlineMap };
  meta: { key: MetaKey; value: number | string };
}
