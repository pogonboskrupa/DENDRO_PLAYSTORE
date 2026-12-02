import { strToU8, zipSync } from 'fflate';
import { collectBundle, safeFileName, type Selection } from '../io/collect';
import { toGeoJson } from '../io/geojson';
import { toGpx } from '../io/gpx';
import { toKml } from '../io/kml';
import { MIME, shareFile } from '../io/share';
import { chooseDialog } from '../ui/dialogs';
import { toast } from '../ui/dom';
import { describeError, type App } from './context';

export type ExportFormat = 'gpx' | 'kml' | 'kmz' | 'geojson';

export async function exportSelection(app: App, name: string, sel: Selection, format?: ExportFormat): Promise<void> {
  const chosen =
    format ??
    ((await chooseDialog(app.t, app.t('export.title'), [
      { value: 'gpx', label: 'GPX' },
      { value: 'kmz', label: 'KMZ' },
      { value: 'kml', label: 'KML' },
      { value: 'geojson', label: 'GeoJSON' },
    ])) as ExportFormat | null);
  if (!chosen) return;
  try {
    const bundle = await collectBundle(app.db, name, sel);
    switch (chosen) {
      case 'gpx':
        return await shareFile(safeFileName(name, 'gpx'), toGpx(bundle), MIME.gpx);
      case 'kml':
        return await shareFile(safeFileName(name, 'kml'), toKml(bundle), MIME.kml);
      case 'kmz':
        return await shareFile(safeFileName(name, 'kmz'), zipSync({ 'doc.kml': strToU8(toKml(bundle)) }), MIME.kmz);
      case 'geojson':
        return await shareFile(safeFileName(name, 'geojson'), toGeoJson(bundle), MIME.geojson);
    }
  } catch (err) {
    toast(app.t('export.error', { reason: describeError(app.t, err) }));
  }
}
