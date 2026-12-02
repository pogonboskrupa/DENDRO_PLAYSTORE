import type { LatLon } from '../geo/geo';
import { distanceM } from '../geo/geo';

export const TILE_SIZE = 256;

/** Terrarium: elevation = R*256 + G + B/256 - 32768 (metres). */
export const decodeTerrarium = (r: number, g: number, b: number): number => r * 256 + g + b / 256 - 32768;

export function decodeTerrariumImage(rgba: Uint8ClampedArray, size = TILE_SIZE): Float32Array {
  const out = new Float32Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = decodeTerrarium(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!);
  return out;
}

/** Global pixel coordinates (Web Mercator) at zoom z. */
export function project(p: LatLon, z: number, tileSize = TILE_SIZE): { x: number; y: number } {
  const scale = tileSize * 2 ** z;
  const lat = Math.max(-85.05112878, Math.min(85.05112878, p.lat));
  const sin = Math.sin((lat * Math.PI) / 180);
  return {
    x: ((p.lon + 180) / 360) * scale,
    y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale,
  };
}

/** Ground size of one pixel in metres at this latitude and zoom. */
export const metresPerPixel = (lat: number, z: number, tileSize = TILE_SIZE): number =>
  (Math.cos((lat * Math.PI) / 180) * 2 * Math.PI * 6_378_137) / (tileSize * 2 ** z);

export type TileLoader = (z: number, x: number, y: number) => Promise<Float32Array | null>;

export interface SlopeAspect {
  /** 0 = flat, 90 = vertical. */
  readonly slopeDeg: number;
  /** Downslope direction, 0 = north, clockwise; null on flat ground. */
  readonly aspectDeg: number | null;
}

/**
 * Horn (1981) 3×3 gradient, the same method GDAL uses. Window values are row-major
 * [a b c / d e f / g h i] with the first row to the north.
 */
export function hornSlopeAspect(w: readonly number[], cellM: number): SlopeAspect {
  const [a, b, c, d, , f, g, h, i] = w as [number, number, number, number, number, number, number, number, number];
  const dzdx = (c + 2 * f + i - (a + 2 * d + g)) / (8 * cellM); // + east
  const dzdy = (g + 2 * h + i - (a + 2 * b + c)) / (8 * cellM); // + south
  const slopeDeg = (Math.atan(Math.hypot(dzdx, dzdy)) * 180) / Math.PI;
  if (dzdx === 0 && dzdy === 0) return { slopeDeg: 0, aspectDeg: null };
  // Downslope vector is -gradient; convert to compass bearing.
  const aspect = (Math.atan2(-dzdx, dzdy) * 180) / Math.PI;
  return { slopeDeg, aspectDeg: (aspect + 360) % 360 };
}

/** Samples a DEM pyramid at its finest zoom, with an LRU of decoded tiles. */
export class DemSampler {
  private readonly cache = new Map<string, Promise<Float32Array | null>>();

  constructor(
    private readonly load: TileLoader,
    readonly zoom: number,
    private readonly maxTiles = 48,
  ) {}

  private tile(x: number, y: number): Promise<Float32Array | null> {
    const key = `${x}/${y}`;
    let t = this.cache.get(key);
    if (t) {
      this.cache.delete(key);
    } else {
      t = this.load(this.zoom, x, y).catch(() => null);
    }
    this.cache.set(key, t);
    if (this.cache.size > this.maxTiles) this.cache.delete(this.cache.keys().next().value!);
    return t;
  }

  private async pixel(gx: number, gy: number): Promise<number | null> {
    const n = 2 ** this.zoom;
    const tx = Math.floor(gx / TILE_SIZE);
    const ty = Math.floor(gy / TILE_SIZE);
    if (tx < 0 || ty < 0 || tx >= n || ty >= n) return null;
    const data = await this.tile(tx, ty);
    if (!data) return null;
    return data[(gy - ty * TILE_SIZE) * TILE_SIZE + (gx - tx * TILE_SIZE)] ?? null;
  }

  /** Bilinear interpolation between the 4 surrounding pixel centres. */
  async elevation(p: LatLon): Promise<number | null> {
    const { x, y } = project(p, this.zoom);
    const x0 = Math.floor(x - 0.5);
    const y0 = Math.floor(y - 0.5);
    const fx = x - 0.5 - x0;
    const fy = y - 0.5 - y0;
    const [a, b, c, d] = await Promise.all([this.pixel(x0, y0), this.pixel(x0 + 1, y0), this.pixel(x0, y0 + 1), this.pixel(x0 + 1, y0 + 1)]);
    if (a === null || b === null || c === null || d === null) return null;
    return a * (1 - fx) * (1 - fy) + b * fx * (1 - fy) + c * (1 - fx) * fy + d * fx * fy;
  }

  async slopeAspect(p: LatLon): Promise<SlopeAspect | null> {
    const { x, y } = project(p, this.zoom);
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const window = await Promise.all(
      [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => this.pixel(cx + dx, cy + dy))),
    );
    if (window.some((v) => v === null)) return null;
    return hornSlopeAspect(window as number[], metresPerPixel(p.lat, this.zoom));
  }

  /** Elevation every ~stepM along a polyline; distance is cumulative ground distance. */
  async profile(line: readonly LatLon[], stepM = 0): Promise<{ d: number; ele: number | null }[]> {
    if (line.length === 0) return [];
    const step = stepM > 0 ? stepM : Math.max(1, metresPerPixel(line[0]!.lat, this.zoom));
    const samples: { p: LatLon; d: number }[] = [{ p: line[0]!, d: 0 }];
    let acc = 0;
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!;
      const b = line[i]!;
      const seg = distanceM(a, b);
      const n = Math.max(1, Math.ceil(seg / step));
      for (let k = 1; k <= n; k++) {
        const t = k / n;
        samples.push({ p: { lat: a.lat + (b.lat - a.lat) * t, lon: a.lon + (b.lon - a.lon) * t }, d: acc + seg * t });
      }
      acc += seg;
      if (samples.length > 5000) break;
    }
    return Promise.all(samples.map(async (s) => ({ d: s.d, ele: await this.elevation(s.p) })));
  }
}

/** Browser loader: same-origin tile URL → decoded elevations. */
export function imageTileLoader(urlFor: (z: number, x: number, y: number) => string): TileLoader {
  return async (z, x, y) => {
    const res = await fetch(urlFor(z, x, y));
    if (!res.ok) return null;
    const bitmap = await createImageBitmap(await res.blob());
    const canvas = new OffscreenCanvas(TILE_SIZE, TILE_SIZE);
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    // Never smooth: interpolating encoded RGB would produce garbage elevations.
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(bitmap, 0, 0, TILE_SIZE, TILE_SIZE);
    bitmap.close();
    return decodeTerrariumImage(ctx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data);
  };
}
