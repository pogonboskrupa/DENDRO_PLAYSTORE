import { unzipSync } from 'fflate';
import type { GeoJsonFeature, GeoJsonGeometry, GeoJsonPosition } from '../core/storage/schema';
import { type ExportBundle, fixed } from './exportModel';
import { normaliseGeoJson } from './geojson';
import { ImportError, LIMITS } from './limits';
import { childText, children, directChildren, escapeXml, parseXml } from './xml';

const coordString = (pts: readonly { lat: number; lon: number; ele?: number }[]): string =>
  pts.map((p) => `${fixed(p.lon)},${fixed(p.lat)}${p.ele !== undefined ? `,${fixed(p.ele, 1)}` : ''}`).join(' ');

export function toKml(b: ExportBundle): string {
  const out: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<kml xmlns="http://www.opengis.net/kml/2.2">',
    `<Document><name>${escapeXml(b.name)}</name>`,
    '<Style id="track"><LineStyle><color>ff0f48d9</color><width>4</width></LineStyle></Style>',
    '<Style id="area"><LineStyle><color>ff2f6f3e</color><width>2</width></LineStyle><PolyStyle><color>402f6f3e</color></PolyStyle></Style>',
  ];
  for (const w of b.waypoints) {
    out.push(
      `<Placemark><name>${escapeXml(w.name)}</name>` +
        (w.note ? `<description>${escapeXml(w.note)}</description>` : '') +
        `<TimeStamp><when>${new Date(w.t).toISOString()}</when></TimeStamp>` +
        `<Point><coordinates>${coordString([w])}</coordinates></Point></Placemark>`,
    );
  }
  for (const t of b.tracks) {
    out.push(
      `<Placemark><name>${escapeXml(t.name)}</name><styleUrl>#track</styleUrl>` +
        `<LineString><tessellate>1</tessellate><coordinates>${coordString(t.points)}</coordinates></LineString></Placemark>`,
    );
  }
  for (const m of b.measurements) {
    const geom =
      m.kind === 'polygon'
        ? `<Polygon><outerBoundaryIs><LinearRing><coordinates>${coordString([...m.points, m.points[0]!])}</coordinates></LinearRing></outerBoundaryIs></Polygon>`
        : `<LineString><tessellate>1</tessellate><coordinates>${coordString(m.points)}</coordinates></LineString>`;
    out.push(`<Placemark><name>${escapeXml(m.name)}</name><styleUrl>#${m.kind === 'polygon' ? 'area' : 'track'}</styleUrl>${geom}</Placemark>`);
  }
  out.push('</Document></kml>');
  return out.join('\n');
}

function parseCoords(text: string | null | undefined): GeoJsonPosition[] {
  if (!text) return [];
  const out: GeoJsonPosition[] = [];
  for (const tuple of text.trim().split(/\s+/)) {
    const [x, y, z] = tuple.split(',').map(Number);
    if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    out.push(z !== undefined && Number.isFinite(z) ? [x, y, z] : [x, y]);
  }
  return out;
}

const coordsOf = (el: Element) => parseCoords(directChildren(el, 'coordinates')[0]?.textContent);

function geometriesOf(el: Element): GeoJsonGeometry[] {
  switch (el.localName) {
    case 'Point': {
      const c = coordsOf(el)[0];
      return c ? [{ type: 'Point', coordinates: c }] : [];
    }
    case 'LineString':
      return [{ type: 'LineString', coordinates: coordsOf(el) }];
    case 'LinearRing':
      return [{ type: 'Polygon', coordinates: [coordsOf(el)] }];
    case 'Polygon': {
      const ring = (wrapper: string) =>
        directChildren(el, wrapper).flatMap((b) => directChildren(b, 'LinearRing').map(coordsOf));
      return [{ type: 'Polygon', coordinates: [...ring('outerBoundaryIs'), ...ring('innerBoundaryIs')] }];
    }
    case 'MultiGeometry':
      return Array.from(el.children).flatMap(geometriesOf);
    case 'Track': {
      // gx:Track: <gx:coord>lon lat alt</gx:coord>
      const coords = directChildren(el, 'coord')
        .map((c) => (c.textContent ?? '').trim().split(/\s+/).map(Number))
        .filter((c) => c.length >= 2 && c.every(Number.isFinite))
        .map((c): GeoJsonPosition => (c.length >= 3 ? [c[0]!, c[1]!, c[2]!] : [c[0]!, c[1]!]));
      return [{ type: 'LineString', coordinates: coords }];
    }
    case 'MultiTrack':
      return directChildren(el, 'Track').flatMap(geometriesOf);
    default:
      return [];
  }
}

const GEOMETRY_TAGS = new Set(['Point', 'LineString', 'LinearRing', 'Polygon', 'MultiGeometry', 'Track', 'MultiTrack']);

export function parseKml(text: string): ReturnType<typeof normaliseGeoJson> {
  const doc = parseXml(text);
  const features: GeoJsonFeature[] = [];
  for (const pm of children(doc, 'Placemark')) {
    const properties: Record<string, string> = {};
    const name = childText(pm, 'name');
    const description = childText(pm, 'description');
    if (name) properties['name'] = name;
    if (description) properties['description'] = description;
    for (const d of children(pm, 'Data')) {
      const key = d.getAttribute('name');
      const value = childText(d, 'value');
      if (key && value !== undefined) properties[key] = value;
    }
    for (const sd of children(pm, 'SimpleData')) {
      const key = sd.getAttribute('name');
      if (key) properties[key] = sd.textContent?.trim() ?? '';
    }
    for (const g of Array.from(pm.children).filter((c) => GEOMETRY_TAGS.has(c.localName)).flatMap(geometriesOf)) {
      features.push({ type: 'Feature', geometry: g, properties });
    }
  }
  return normaliseGeoJson({ type: 'FeatureCollection', features });
}

/** Unzips with size/entry caps checked BEFORE inflating (zip-bomb guard). */
export function safeUnzip(bytes: Uint8Array, accept: (name: string) => boolean): Record<string, Uint8Array> {
  let total = 0;
  let entries = 0;
  let overflow = false;
  const files = unzipSync(bytes, {
    filter: (f) => {
      if (!accept(f.name)) return false;
      entries++;
      total += f.originalSize;
      if (entries > LIMITS.maxZipEntries || total > LIMITS.maxUnzippedBytes) overflow = true;
      return !overflow;
    },
  });
  if (overflow) throw new ImportError('too_large', 'Archive too large');
  return files;
}

export function parseKmz(bytes: Uint8Array): ReturnType<typeof normaliseGeoJson> {
  const files = safeUnzip(bytes, (n) => n.toLowerCase().endsWith('.kml'));
  // Spec: the first .kml at the root (conventionally doc.kml) is the main document.
  const names = Object.keys(files).sort((a, b) => a.split('/').length - b.split('/').length || (a === 'doc.kml' ? -1 : 1));
  const main = names[0];
  if (!main) throw new ImportError('invalid', 'KMZ contains no KML');
  return parseKml(new TextDecoder().decode(files[main]));
}
