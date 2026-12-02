import type { TileLayer } from 'leaflet';

/**
 * Online base maps are intentionally EMPTY in v1. Every candidate needs a licence decision first
 * (docs/PLAN.md §7.1): OSM standard tiles, Esri, Google and Bing are not usable in a paid app
 * without a contract. Add a provider here only with its terms recorded in docs/DECISIONS.md.
 * Offline MBTiles/SQLiteDB import (Phase 2) is the primary base map source.
 */
export interface BasemapDef {
  readonly id: string;
  readonly label: string;
  /** Shown on the map; required by every provider's terms. */
  readonly attribution: string;
  readonly create: () => TileLayer;
}

export const ONLINE_BASEMAPS: readonly BasemapDef[] = [];
