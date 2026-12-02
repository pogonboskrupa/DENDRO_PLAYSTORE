import { Capacitor, registerPlugin } from '@capacitor/core';
import { cacheableSources } from './basemaps';
import type { OnlineMap } from '../core/storage/schema';
import { type Bounds, planDownload, tilesIn, type TileCoord } from './tileMath';

export interface OnlineTilesPlugin {
  registerSources(options: { sources: { id: string; urlTemplate: string; subdomains: string }[]; limitMb: number }): Promise<void>;
  stats(): Promise<{ sizeBytes: number; limitBytes: number }>;
  clear(): Promise<void>;
}

export const OnlineTiles = registerPlugin<OnlineTilesPlugin>('OnlineTiles');

export const TILE_CACHE_LIMITS_MB = [200, 500, 1000, 2000] as const;
export const DEFAULT_TILE_CACHE_MB = 500;
/** Hard cap on one area download; keeps a mis-tap from pulling tens of thousands of tiles. */
export const MAX_DOWNLOAD_TILES = 2500;
/** Providers ask for few parallel connections. */
const DOWNLOAD_CONCURRENCY = 2;
/** Average PNG/JPEG tile size, for the pre-download estimate only. */
export const AVG_TILE_BYTES = 20 * 1024;

export const tileCacheSupported = (): boolean => Capacitor.isNativePlatform();

let proxyReady = false;
let lastRegistration = '';

/**
 * Tells the native layer which sources it may fetch and cache. Until this succeeds, tiles load
 * directly from the provider (no offline cache) rather than failing.
 */
export async function registerOnlineSources(online: readonly OnlineMap[], limitMb: number): Promise<void> {
  if (!tileCacheSupported()) return;
  const sources = cacheableSources(online);
  const key = JSON.stringify([sources, limitMb]);
  if (key === lastRegistration && proxyReady) return;
  try {
    await OnlineTiles.registerSources({ sources, limitMb });
    proxyReady = true;
    lastRegistration = key;
  } catch (err) {
    console.warn('Online tile cache unavailable', err);
    proxyReady = false;
  }
}

export const proxyPath = (id: string): string => `/_online_tiles/${id}`;

/** Same-origin cached URL when the native cache is active, else the provider URL as given. */
export function onlineTileTemplate(id: string, direct: string, origin: string = location.origin): string {
  return proxyReady ? `${origin}${proxyPath(id)}/{z}/{x}/{y}` : direct;
}

export const isProxyActive = (): boolean => proxyReady;

export interface DownloadProgress {
  readonly done: number;
  readonly failed: number;
  readonly total: number;
}

/**
 * Loads tiles through the cache by requesting them like the map does. Stops promptly on abort;
 * already cached tiles are not fetched again (the native side answers them from disk).
 */
export async function prefetchTiles(
  sourceId: string,
  tiles: Iterable<TileCoord>,
  total: number,
  signal: AbortSignal,
  onProgress: (p: DownloadProgress) => void,
  origin: string = location.origin,
): Promise<DownloadProgress> {
  const iterator = tiles[Symbol.iterator]();
  let done = 0;
  let failed = 0;
  const worker = async () => {
    for (let next = iterator.next(); !next.done && !signal.aborted; next = iterator.next()) {
      const { z, x, y } = next.value;
      try {
        const res = await fetch(`${origin}${proxyPath(sourceId)}/${z}/${x}/${y}`, { signal });
        if (res.ok) await res.arrayBuffer();
        else failed++;
      } catch {
        if (signal.aborted) return;
        failed++;
      }
      done++;
      onProgress({ done, failed, total });
    }
  };
  await Promise.all(Array.from({ length: DOWNLOAD_CONCURRENCY }, worker));
  return { done, failed, total };
}

export function planAreaDownload(bounds: Bounds, zoom: number, sourceMaxZoom: number) {
  const plan = planDownload(bounds, zoom, sourceMaxZoom, MAX_DOWNLOAD_TILES);
  return plan ? { ...plan, tiles: () => tilesIn(bounds, plan.zMin, plan.zMax), estimatedBytes: plan.count * AVG_TILE_BYTES } : null;
}
