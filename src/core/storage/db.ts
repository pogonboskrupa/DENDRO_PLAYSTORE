import { openDB, type IDBPDatabase } from 'idb';
import { migrations as allMigrations, pendingMigrations, type Migration } from './migrations';
import type { AppDb } from './schema';

export const DB_NAME = 'bih-sumar';

export type AppDatabase = IDBPDatabase<AppDb>;

export class StorageUnavailableError extends Error {
  constructor(cause: unknown) {
    super('IndexedDB unavailable', { cause });
    this.name = 'StorageUnavailableError';
  }
}

/** `migrations` is injectable so tests can open the DB at an older schema version. */
export async function openAppDb(
  name: string = DB_NAME,
  migrations: readonly Migration[] = allMigrations,
): Promise<AppDatabase> {
  if (typeof indexedDB === 'undefined') {
    throw new StorageUnavailableError(new Error('indexedDB is undefined'));
  }
  try {
    const db: AppDatabase = await openDB<AppDb>(name, migrations.length, {
      upgrade(database, oldVersion, newVersion, tx) {
        for (const migrate of pendingMigrations(oldVersion, newVersion ?? migrations.length, migrations)) {
          migrate(database, tx);
        }
      },
      blocking() {
        // A newer schema is waiting (app update + WebView reload): release our handle.
        db.close();
      },
    });
    return db;
  } catch (err) {
    throw new StorageUnavailableError(err);
  }
}

/** Ask the browser not to evict our data under storage pressure. Best effort. */
export async function requestPersistence(): Promise<boolean> {
  try {
    return (await navigator.storage?.persist?.()) ?? false;
  } catch {
    return false;
  }
}
