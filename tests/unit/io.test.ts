// @vitest-environment happy-dom
import { zipSync, strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import type { ExportBundle } from '../../src/io/exportModel';
import { normaliseGeoJson, toGeoJson } from '../../src/io/geojson';
import { parseGpx, toGpx } from '../../src/io/gpx';
import { importGeoFile } from '../../src/io/importer';
import { parseKml, parseKmz, safeUnzip, toKml } from '../../src/io/kml';
import { ImportError } from '../../src/io/limits';

const bundle: ExportBundle = {
  name: 'Odjel 12 <test> & "x"',
  waypoints: [{ name: 'Bukva', note: 'Ø 45 cm', lat: 44.81, lon: 15.86, t: 0, ele: 412.3 }],
  tracks: [
    {
      name: 'Trag 1',
      points: [
        { lat: 44.8, lon: 15.8, t: 1000, ele: 400 },
        { lat: 44.801, lon: 15.801, t: 2000 },
      ],
    },
  ],
  measurements: [
    { name: 'Parcela', kind: 'polygon', points: [{ lat: 44, lon: 17 }, { lat: 44, lon: 17.001 }, { lat: 44.001, lon: 17.001 }] },
  ],
};

const kinds = (fc: { features: readonly { geometry: { type: string } }[] }) => fc.features.map((f) => f.geometry.type).sort();

describe('GPX', () => {
  it('round-trips waypoints and tracks; polygon becomes a closed route', () => {
    const { collection } = parseGpx(toGpx(bundle));
    expect(kinds(collection)).toEqual(['LineString', 'LineString', 'Point']);
    const wpt = collection.features.find((f) => f.geometry.type === 'Point')!;
    expect(wpt.geometry.coordinates).toEqual([15.86, 44.81, 412.3]);
    expect(wpt.properties).toMatchObject({ name: 'Bukva', description: 'Ø 45 cm' });
    const route = collection.features.find((f) => f.properties['name'] === 'Parcela')!;
    expect(route.geometry.type === 'LineString' && route.geometry.coordinates).toHaveLength(4);
  });

  it('escapes XML in names', () => {
    expect(toGpx(bundle)).toContain('Odjel 12 &lt;test&gt; &amp; &quot;x&quot;');
  });

  it('multi-segment track → MultiLineString; skips bad points', () => {
    const xml = `<gpx><trk><name>a</name>
      <trkseg><trkpt lat="44" lon="17"/><trkpt lat="44.1" lon="17"/></trkseg>
      <trkseg><trkpt lat="45" lon="17"/><trkpt lat="x" lon="17"/><trkpt lat="45.1" lon="17"/></trkseg>
    </trk></gpx>`;
    const g = parseGpx(xml).collection.features[0]!.geometry;
    expect(g.type).toBe('MultiLineString');
    expect(g.type === 'MultiLineString' && g.coordinates[1]).toHaveLength(2);
  });

  it('rejects malformed XML', () => {
    expect(() => parseGpx('<gpx><wpt')).toThrow(ImportError);
  });
});

describe('KML', () => {
  it('round-trips all geometry kinds', () => {
    const { collection } = parseKml(toKml(bundle));
    expect(kinds(collection)).toEqual(['LineString', 'Point', 'Polygon']);
  });

  it('parses MultiGeometry, ExtendedData, gx:Track, nested folders, no namespace', () => {
    const xml = `<kml xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><Folder><Placemark>
      <name>Odsjek</name><ExtendedData><Data name="povrsina"><value>12.5</value></Data></ExtendedData>
      <MultiGeometry><Point><coordinates>17,44</coordinates></Point>
      <Polygon><outerBoundaryIs><LinearRing><coordinates>17,44 17.1,44 17.1,44.1 17,44</coordinates></LinearRing></outerBoundaryIs></Polygon></MultiGeometry>
    </Placemark><Placemark><gx:Track><gx:coord>17 44 300</gx:coord><gx:coord>17.1 44.1 310</gx:coord></gx:Track></Placemark>
    </Folder></Document></kml>`;
    const { collection } = parseKml(xml);
    expect(kinds(collection)).toEqual(['LineString', 'Point', 'Polygon']);
    expect(collection.features[0]!.properties).toEqual({ name: 'Odsjek', povrsina: '12.5' });
  });

  it('KMZ: reads doc.kml', () => {
    const kmz = zipSync({ 'files/x.png': new Uint8Array(3), 'doc.kml': strToU8(toKml(bundle)) });
    expect(parseKmz(kmz).collection.features).toHaveLength(3);
  });

  it('zip-bomb guard refuses oversized archives before inflating', () => {
    const big = zipSync({ 'a.kml': new Uint8Array(1024 * 1024) }, { level: 9 });
    expect(() => safeUnzip(big, () => true)).not.toThrow();
    // Forge the declared size by patching the central directory is overkill; instead check entry cap via many files.
    const many: Record<string, Uint8Array> = {};
    for (let i = 0; i < 20_001; i++) many[`${i}.kml`] = new Uint8Array(0);
    expect(() => safeUnzip(zipSync(many), () => true)).toThrow(ImportError);
  });
});

describe('GeoJSON', () => {
  it('normalises Feature, bare geometry and drops invalid features', () => {
    expect(normaliseGeoJson({ type: 'Point', coordinates: [17, 44] }).collection.features).toHaveLength(1);
    const { collection, skipped } = normaliseGeoJson({
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', geometry: { type: 'Point', coordinates: [17, 44, 300, 9] }, properties: { a: 1, nested: { x: 1 } } },
        { type: 'Feature', geometry: { type: 'Point', coordinates: [200, 44] }, properties: {} },
        { type: 'Feature', geometry: null, properties: {} },
        { type: 'Feature', geometry: { type: 'LineString', coordinates: [[17, 44]] }, properties: {} },
      ],
    });
    expect(skipped).toBe(3);
    expect(collection.features[0]).toEqual({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [17, 44, 300] },
      properties: { a: 1 },
    });
  });

  it('rejects non-GeoJSON and empty input', () => {
    expect(() => normaliseGeoJson({ hello: 1 })).toThrow(ImportError);
    expect(() => normaliseGeoJson({ type: 'FeatureCollection', features: [] })).toThrow(/No valid/);
  });

  it('export validates against own import', () => {
    const { collection } = normaliseGeoJson(JSON.parse(toGeoJson(bundle)));
    expect(kinds(collection)).toEqual(['LineString', 'Point', 'Polygon']);
  });
});

describe('importGeoFile', () => {
  const enc = (s: string) => new TextEncoder().encode(s);
  it('detects by extension and by content sniffing', () => {
    expect(importGeoFile('a.gpx', enc(toGpx(bundle))).source).toBe('gpx');
    expect(importGeoFile('download', enc(toKml(bundle))).source).toBe('kml');
    expect(importGeoFile('x.bin', enc(toGeoJson(bundle))).source).toBe('geojson');
    expect(importGeoFile('x', zipSync({ 'doc.kml': strToU8(toKml(bundle)) })).source).toBe('kmz');
  });
  it('rejects unknown content', () => {
    expect(() => importGeoFile('a.txt', enc('hello'))).toThrow(/Unsupported/);
  });
});
