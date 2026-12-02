import type { ImportedLayer } from '../core/storage/schema';
import { normaliseGeoJson } from './geojson';
import { parseGpx } from './gpx';
import { parseKml, parseKmz } from './kml';
import { ImportError, LIMITS } from './limits';

export interface ImportResult {
  readonly source: ImportedLayer['source'];
  readonly collection: ImportedLayer['geojson'];
  readonly skipped: number;
}

const isZip = (b: Uint8Array) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04;

function detect(name: string, bytes: Uint8Array): ImportedLayer['source'] {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'kmz' || isZip(bytes)) return 'kmz';
  if (ext === 'gpx') return 'gpx';
  if (ext === 'kml') return 'kml';
  if (ext === 'geojson' || ext === 'json') return 'geojson';
  // Sniff text formats when the extension is missing or wrong (common with shared files).
  const head = new TextDecoder().decode(bytes.subarray(0, 512)).trimStart();
  if (head.startsWith('{')) return 'geojson';
  if (/<gpx[\s>]/.test(head)) return 'gpx';
  if (/<kml[\s>]/.test(head)) return 'kml';
  throw new ImportError('unsupported', 'Unsupported file type');
}

export function importGeoFile(name: string, bytes: Uint8Array): ImportResult {
  if (bytes.byteLength > LIMITS.maxFileBytes) throw new ImportError('too_large', 'File too large');
  const source = detect(name, bytes);
  const text = () => new TextDecoder().decode(bytes);
  let parsed: ReturnType<typeof normaliseGeoJson>;
  switch (source) {
    case 'gpx':
      parsed = parseGpx(text());
      break;
    case 'kml':
      parsed = parseKml(text());
      break;
    case 'kmz':
      parsed = parseKmz(bytes);
      break;
    case 'geojson': {
      let data: unknown;
      try {
        data = JSON.parse(text());
      } catch {
        throw new ImportError('invalid', 'Malformed JSON');
      }
      parsed = normaliseGeoJson(data);
      break;
    }
  }
  return { source, collection: parsed.collection, skipped: parsed.skipped };
}
