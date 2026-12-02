import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { toBase64 } from '../core/bytes';

export const MIME = {
  gpx: 'application/gpx+xml',
  kml: 'application/vnd.google-earth.kml+xml',
  kmz: 'application/vnd.google-earth.kmz',
  geojson: 'application/geo+json',
  zip: 'application/zip',
} as const;

/**
 * Native: writes to the cache dir and opens the system share sheet (Drive, Viber, mail, "Save to…").
 * No storage permission needed. Web: triggers a download.
 */
export async function shareFile(fileName: string, data: Uint8Array | string, mime: string): Promise<void> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: mime }));
    const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    return;
  }
  const { uri } = await Filesystem.writeFile({
    path: `export/${fileName}`,
    directory: Directory.Cache,
    data: toBase64(bytes),
    recursive: true,
  });
  await Share.share({ title: fileName, files: [uri] });
}

/** Reads a user-picked file. <input type=file> uses the system picker (SAF): no permission needed. */
export function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', accept });
    input.addEventListener('change', () => resolve(input.files?.[0] ?? null), { once: true });
    input.addEventListener('cancel', () => resolve(null), { once: true });
    input.click();
  });
}
