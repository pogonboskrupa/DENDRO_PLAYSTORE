export interface Bounds {
  readonly west: number;
  readonly south: number;
  readonly east: number;
  readonly north: number;
}

export interface TileCoord {
  readonly z: number;
  readonly x: number;
  readonly y: number;
}

const MAX_LAT = 85.05112878;

export const lonToTileX = (lon: number, z: number): number => Math.floor(((lon + 180) / 360) * 2 ** z);

export function latToTileY(lat: number, z: number): number {
  const clamped = Math.max(-MAX_LAT, Math.min(MAX_LAT, lat));
  const rad = (clamped * Math.PI) / 180;
  return Math.floor(((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * 2 ** z);
}

interface Range {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

function rangeAt(b: Bounds, z: number): Range {
  const max = 2 ** z - 1;
  const clamp = (n: number) => Math.max(0, Math.min(max, n));
  return {
    x0: clamp(lonToTileX(b.west, z)),
    x1: clamp(lonToTileX(b.east, z)),
    y0: clamp(latToTileY(b.north, z)),
    y1: clamp(latToTileY(b.south, z)),
  };
}

export function countTiles(b: Bounds, zMin: number, zMax: number): number {
  let n = 0;
  for (let z = zMin; z <= zMax; z++) {
    const r = rangeAt(b, z);
    n += (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  }
  return n;
}

export function* tilesIn(b: Bounds, zMin: number, zMax: number): Generator<TileCoord> {
  for (let z = zMin; z <= zMax; z++) {
    const r = rangeAt(b, z);
    for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) yield { z, x, y };
  }
}

export interface DownloadPlan {
  readonly zMin: number;
  readonly zMax: number;
  readonly count: number;
}

/**
 * Picks how deep to download: the current zoom plus up to `extraLevels` finer ones, as many as fit
 * under `maxTiles`. Null when even the current zoom alone is too large (user must zoom in).
 */
export function planDownload(b: Bounds, zoom: number, sourceMaxZoom: number, maxTiles: number, extraLevels = 2): DownloadPlan | null {
  const zMin = Math.max(0, Math.min(Math.round(zoom), sourceMaxZoom));
  for (let zMax = Math.min(zMin + extraLevels, sourceMaxZoom); zMax >= zMin; zMax--) {
    const count = countTiles(b, zMin, zMax);
    if (count <= maxTiles) return { zMin, zMax, count };
  }
  return null;
}
