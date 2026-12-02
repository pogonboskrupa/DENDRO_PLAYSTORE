import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { blobToBytes, fromBase64, toBase64 } from '../bytes';

/**
 * Photos live as files in the app's private data dir (Context.getFilesDir()), never as base64
 * in IndexedDB: keeps the DB small and lets the WebView load images straight from disk.
 */
export interface PhotoStore {
  save(bytes: Uint8Array, name?: string): Promise<string>;
  read(name: string): Promise<Uint8Array>;
  remove(name: string): Promise<void>;
  /** URL usable in <img src>. */
  url(name: string): Promise<string>;
}

const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$/;
/** Names are also used as file paths, so anything else (e.g. from a backup) is rejected. */
export const isPhotoName = (name: string): boolean => NAME.test(name);
export const newPhotoName = (): string => `${crypto.randomUUID()}.jpg`;

const DIR = 'photos';

function checked(name: string): string {
  if (!isPhotoName(name)) throw new Error(`Invalid photo name: ${name}`);
  return `${DIR}/${name}`;
}

export function createFilesystemPhotoStore(): PhotoStore {
  const readBytes = async (name: string): Promise<Uint8Array> => {
    const { data } = await Filesystem.readFile({ path: checked(name), directory: Directory.Data });
    return typeof data === 'string' ? fromBase64(data) : blobToBytes(data);
  };
  return {
    async save(bytes, name = newPhotoName()) {
      await Filesystem.writeFile({ path: checked(name), directory: Directory.Data, data: toBase64(bytes), recursive: true });
      return name;
    },
    read: readBytes,
    async remove(name) {
      try {
        await Filesystem.deleteFile({ path: checked(name), directory: Directory.Data });
      } catch {
        // already gone
      }
    },
    async url(name) {
      if (Capacitor.isNativePlatform()) {
        const { uri } = await Filesystem.getUri({ path: checked(name), directory: Directory.Data });
        return Capacitor.convertFileSrc(uri);
      }
      return URL.createObjectURL(new Blob([new Uint8Array(await readBytes(name))], { type: 'image/jpeg' }));
    },
  };
}

export function createMemoryPhotoStore(): PhotoStore & { readonly files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    async save(bytes, name = newPhotoName()) {
      checked(name);
      files.set(name, bytes);
      return name;
    },
    async read(name) {
      const f = files.get(name);
      if (!f) throw new Error('not found');
      return f;
    },
    async remove(name) {
      files.delete(name);
    },
    async url(name) {
      return `memory:${name}`;
    },
  };
}
