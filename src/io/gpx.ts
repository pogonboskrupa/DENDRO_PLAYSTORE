import { APP_NAME } from '../config/app';
import type { GeoJsonFeature, GeoJsonPosition } from '../core/storage/schema';
import { type ExportBundle, fixed, iso } from './exportModel';
import { normaliseGeoJson } from './geojson';
import { childText, children, directChildren, escapeXml, num, parseXml } from './xml';

/** GPX 1.1. Polygons have no GPX equivalent; closed measurements are exported as routes. */
export function toGpx(b: ExportBundle): string {
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<gpx version="1.1" creator="${escapeXml(APP_NAME)}" xmlns="http://www.topografix.com/GPX/1/1">`,
    `  <metadata><name>${escapeXml(b.name)}</name></metadata>`,
  ];
  for (const w of b.waypoints) {
    out.push(
      `  <wpt lat="${fixed(w.lat)}" lon="${fixed(w.lon)}">` +
        (w.ele !== undefined ? `<ele>${fixed(w.ele, 1)}</ele>` : '') +
        `<time>${iso(w.t)}</time><name>${escapeXml(w.name)}</name>` +
        (w.note ? `<desc>${escapeXml(w.note)}</desc>` : '') +
        '</wpt>',
    );
  }
  for (const m of b.measurements) {
    const pts = m.kind === 'polygon' && m.points.length > 0 ? [...m.points, m.points[0]!] : m.points;
    out.push(`  <rte><name>${escapeXml(m.name)}</name>`);
    for (const p of pts) out.push(`    <rtept lat="${fixed(p.lat)}" lon="${fixed(p.lon)}"/>`);
    out.push('  </rte>');
  }
  for (const t of b.tracks) {
    out.push(`  <trk><name>${escapeXml(t.name)}</name><trkseg>`);
    for (const p of t.points) {
      out.push(
        `    <trkpt lat="${fixed(p.lat)}" lon="${fixed(p.lon)}">` +
          (p.ele !== undefined ? `<ele>${fixed(p.ele, 1)}</ele>` : '') +
          `<time>${iso(p.t)}</time></trkpt>`,
      );
    }
    out.push('  </trkseg></trk>');
  }
  out.push('</gpx>');
  return out.join('\n');
}

const pos = (el: Element): GeoJsonPosition | null => {
  const lat = num(el.getAttribute('lat'));
  const lon = num(el.getAttribute('lon'));
  if (lat === undefined || lon === undefined) return null;
  const ele = num(childText(el, 'ele'));
  return ele !== undefined ? [lon, lat, ele] : [lon, lat];
};

const props = (el: Element): Record<string, string> => {
  const p: Record<string, string> = {};
  for (const k of ['name', 'desc', 'cmt', 'time', 'type']) {
    const v = childText(el, k);
    if (v !== undefined) p[k === 'desc' ? 'description' : k] = v;
  }
  return p;
};

export function parseGpx(text: string): ReturnType<typeof normaliseGeoJson> {
  const doc = parseXml(text);
  const features: GeoJsonFeature[] = [];
  const positions = (els: Element[]) => els.map(pos).filter((p): p is GeoJsonPosition => p !== null);

  for (const w of children(doc, 'wpt')) {
    const p = pos(w);
    if (p) features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: p }, properties: props(w) });
  }
  for (const r of children(doc, 'rte')) {
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: positions(directChildren(r, 'rtept')) },
      properties: props(r),
    });
  }
  for (const t of children(doc, 'trk')) {
    const segs = directChildren(t, 'trkseg')
      .map((s) => positions(directChildren(s, 'trkpt')))
      .filter((s) => s.length >= 2);
    if (segs.length === 0) continue;
    features.push({
      type: 'Feature',
      geometry: segs.length === 1 ? { type: 'LineString', coordinates: segs[0]! } : { type: 'MultiLineString', coordinates: segs },
      properties: props(t),
    });
  }
  // Re-validate through the GeoJSON gate: one place enforces ranges and limits.
  return normaliseGeoJson({ type: 'FeatureCollection', features });
}
