import { z } from 'zod';
import type { GeoJsonFeature, GeoJsonFeatureCollection, GeoJsonGeometry } from '../core/storage/schema';
import { ImportError, LIMITS } from './limits';

const lon = z.number().finite().min(-180).max(180);
const lat = z.number().finite().min(-90).max(90);
// [lon, lat, ele?]; extra dimensions (M values) are dropped by normalisation.
const position = z
  .array(z.number().finite())
  .min(2)
  .refine((p) => lon.safeParse(p[0]).success && lat.safeParse(p[1]).success, 'coordinate out of range')
  .transform((p) => (p.length > 2 && p[2] !== undefined ? [p[0]!, p[1]!, p[2]] : [p[0]!, p[1]!]));
const line = z.array(position).min(2);
const ring = z.array(position).min(4);
const polygon = z.array(ring).min(1);

const geometry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: position }),
  z.object({ type: z.literal('MultiPoint'), coordinates: z.array(position).min(1) }),
  z.object({ type: z.literal('LineString'), coordinates: line }),
  z.object({ type: z.literal('MultiLineString'), coordinates: z.array(line).min(1) }),
  z.object({ type: z.literal('Polygon'), coordinates: polygon }),
  z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(polygon).min(1) }),
]);

const primitive = z.union([z.string().max(LIMITS.maxStringLength), z.number().finite(), z.boolean(), z.null()]);

// Non-primitive property values (nested objects, arrays) are dropped instead of rejecting the file.
const properties = z
  .record(z.string(), z.unknown())
  .nullish()
  .transform((p) => {
    const out: Record<string, string | number | boolean | null> = {};
    for (const [k, v] of Object.entries(p ?? {})) {
      const r = primitive.safeParse(typeof v === 'string' ? v.slice(0, LIMITS.maxStringLength) : v);
      if (r.success && k.length <= 200) out[k] = r.data;
    }
    return out;
  });

const feature = z.object({ type: z.literal('Feature'), geometry: geometry.nullable(), properties });

const input = z.union([
  z.object({ type: z.literal('FeatureCollection'), features: z.array(z.unknown()).max(LIMITS.maxFeatures) }),
  z.object({ type: z.literal('Feature') }).passthrough(),
  z.object({ type: z.string(), coordinates: z.unknown() }),
]);

export function countPositions(g: GeoJsonGeometry): number {
  switch (g.type) {
    case 'Point':
      return 1;
    case 'MultiPoint':
    case 'LineString':
      return g.coordinates.length;
    case 'MultiLineString':
    case 'Polygon':
      return g.coordinates.reduce((n, l) => n + l.length, 0);
    case 'MultiPolygon':
      return g.coordinates.reduce((n, p) => n + p.reduce((m, r) => m + r.length, 0), 0);
  }
}

/**
 * Validates untrusted GeoJSON into our normalised FeatureCollection. Invalid features are
 * skipped and counted rather than failing the whole import: real-world files are messy.
 */
export function normaliseGeoJson(data: unknown): { collection: GeoJsonFeatureCollection; skipped: number } {
  const top = input.safeParse(data);
  if (!top.success) throw new ImportError('invalid', 'Not a GeoJSON object');

  const raw: unknown[] =
    top.data.type === 'FeatureCollection' && 'features' in top.data
      ? top.data.features
      : top.data.type === 'Feature'
        ? [top.data]
        : [{ type: 'Feature', geometry: top.data, properties: {} }];

  const features: GeoJsonFeature[] = [];
  let skipped = 0;
  let positions = 0;
  for (const item of raw) {
    const f = feature.safeParse(item);
    if (!f.success || !f.data.geometry) {
      skipped++;
      continue;
    }
    const geom = f.data.geometry as GeoJsonGeometry;
    positions += countPositions(geom);
    if (positions > LIMITS.maxPositions) throw new ImportError('too_complex', 'Too many coordinates');
    features.push({ type: 'Feature', geometry: geom, properties: f.data.properties });
  }
  if (features.length === 0) throw new ImportError('empty', 'No valid features');
  return { collection: { type: 'FeatureCollection', features }, skipped };
}

export function toGeoJson(b: import('./exportModel').ExportBundle): string {
  const pos = (p: { lat: number; lon: number; ele?: number }): number[] =>
    p.ele !== undefined ? [p.lon, p.lat, p.ele] : [p.lon, p.lat];
  const features: GeoJsonFeature[] = [
    ...b.waypoints.map((w): GeoJsonFeature => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: pos(w) },
      properties: { name: w.name, description: w.note, time: new Date(w.t).toISOString(), kind: 'waypoint' },
    })),
    ...b.tracks.map((t): GeoJsonFeature => ({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: t.points.map(pos) },
      properties: { name: t.name, kind: 'track' },
    })),
    ...b.measurements.map((m): GeoJsonFeature => ({
      type: 'Feature',
      geometry:
        m.kind === 'polygon'
          ? { type: 'Polygon', coordinates: [[...m.points, m.points[0]!].map(pos)] }
          : { type: 'LineString', coordinates: m.points.map(pos) },
      properties: { name: m.name, kind: 'measurement' },
    })),
  ];
  return JSON.stringify({ type: 'FeatureCollection', features } satisfies GeoJsonFeatureCollection);
}
