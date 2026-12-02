import type { IDBPDatabase, IDBPTransaction, StoreNames } from 'idb';
import type { AppDb } from './schema';

export type UpgradeTx = IDBPTransaction<AppDb, StoreNames<AppDb>[], 'versionchange'>;
export type Migration = (db: IDBPDatabase<AppDb>, tx: UpgradeTx) => void;

/**
 * Append-only. Index N upgrades schema N-1 → N; the DB version is migrations.length.
 * Never edit a shipped migration: users have no server to restore from, so a broken
 * migration is permanent data loss. Add a new one instead.
 */
export const migrations: readonly Migration[] = [
  // v1 — initial schema
  (db) => {
    db.createObjectStore('tracks', { keyPath: 'id' }).createIndex('byUpdated', 'updatedAt');
    db.createObjectStore('trackPoints', { autoIncrement: true }).createIndex('byTrackTime', [
      'trackId',
      't',
    ]);
    db.createObjectStore('waypoints', { keyPath: 'id' }).createIndex('byCreated', 'createdAt');
    db.createObjectStore('meta');
  },
  // v2 — journal seq for crash recovery; measurements, imported layers, offline maps
  (db, tx) => {
    tx.objectStore('trackPoints').createIndex('byTrackSeq', ['trackId', 'seq'], { unique: true });
    db.createObjectStore('measurements', { keyPath: 'id' }).createIndex('byCreated', 'createdAt');
    db.createObjectStore('layers', { keyPath: 'id' });
    db.createObjectStore('maps', { keyPath: 'id' });
  },
  // v3 — user-defined online tile sources
  (db) => {
    db.createObjectStore('onlineMaps', { keyPath: 'id' });
  },
];

export const SCHEMA_VERSION = migrations.length;

/** Migrations to run, in order, when moving from oldVersion to newVersion. */
export function pendingMigrations(
  oldVersion: number,
  newVersion: number,
  all: readonly Migration[] = migrations,
): readonly Migration[] {
  if (newVersion > all.length) {
    throw new RangeError(`No migration defined for schema v${newVersion}`);
  }
  return all.slice(Math.max(0, oldVersion), newVersion);
}
