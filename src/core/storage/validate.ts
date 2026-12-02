import { z } from 'zod';
import type { ImportedLayer, Measurement, OnlineMap, Track, TrackPoint, Waypoint } from './schema';
import { checkTileUrl } from '../../map/basemaps';
import { isPhotoName } from './photos';
import { normaliseGeoJson } from '../../io/geojson';

/** Runtime validators for data crossing a trust boundary (backups). Types are checked against the schema. */
const lat = z.number().finite().min(-90).max(90);
const lon = z.number().finite().min(-180).max(180);
const id = z.string().regex(/^[A-Za-z0-9-]{1,64}$/);
const text = (max: number) => z.string().max(max);
const time = z.number().int().nonnegative();
const optNum = z.number().finite().exactOptional();

export const trackSchema = z.object({
  id,
  name: text(500),
  createdAt: time,
  updatedAt: time,
  journalSeq: z.number().int().nonnegative().exactOptional(),
  note: text(10_000).exactOptional(),
}) satisfies z.ZodType<Track>;

export const trackPointSchema = z.object({
  trackId: id,
  t: time,
  lat,
  lon,
  ele: optNum,
  acc: z.number().finite().nonnegative().exactOptional(),
  seq: z.number().int().positive().exactOptional(),
}) satisfies z.ZodType<TrackPoint>;

export const waypointSchema = z.object({
  id,
  lat,
  lon,
  ele: optNum,
  name: text(500),
  note: text(10_000),
  createdAt: time,
  photos: z.array(z.string().refine(isPhotoName)).max(50).exactOptional(),
}) satisfies z.ZodType<Waypoint>;

export const measurementSchema = z.object({
  id,
  kind: z.enum(['line', 'polygon']),
  name: text(500),
  points: z.array(z.object({ lat, lon })).min(2).max(10_000),
  createdAt: time,
}) satisfies z.ZodType<Measurement>;

export const layerSchema = z
  .object({
    id,
    name: text(500),
    source: z.enum(['gpx', 'kml', 'kmz', 'geojson']),
    createdAt: time,
    visible: z.boolean(),
    geojson: z.unknown(),
  })
  .transform((l): ImportedLayer => ({ ...l, geojson: normaliseGeoJson(l.geojson).collection }));

export const onlineMapSchema = z.object({
  id,
  name: text(200),
  urlTemplate: z.string().refine((u) => checkTileUrl(u).ok, 'invalid tile URL'),
  maxZoom: z.number().int().min(1).max(22),
  subdomains: z.string().regex(/^[A-Za-z0-9]{1,8}$/).exactOptional(),
  attribution: text(500),
  createdAt: time,
}) satisfies z.ZodType<OnlineMap>;
