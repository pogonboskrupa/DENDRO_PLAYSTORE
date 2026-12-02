import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Fix } from '../core/platform/location';
import type { GeoJsonFeatureCollection, LatLonPoint, Measurement, OfflineMap, Waypoint } from '../core/storage/schema';
import { h } from '../ui/h';
import { escapeHtml, tileUrlTemplate } from './offlineMaps';
import { onlineTileTemplate } from './onlineCache';
import type { Bounds } from './tileMath';

// Geographic centre of BiH; used only until the first fix or saved view exists.
const DEFAULT_VIEW: L.LatLngTuple = [44.0, 17.8];
const DEFAULT_ZOOM = 8;

const COLORS = { track: '#d9480f', live: '#c92a2a', waypoint: '#2f6f3e', measure: '#7048e8', layer: '#1971c2' } as const;

const ll = (p: LatLonPoint): L.LatLngTuple => [p.lat, p.lon];

/** Properties table for imported features. DOM nodes, never HTML strings. */
function propertiesPopup(props: Readonly<Record<string, unknown>>): HTMLElement {
  const rows = Object.entries(props)
    .slice(0, 50)
    .map(([k, v]) => h('tr', {}, h('th', {}, k), h('td', {}, String(v ?? ''))));
  return h('table', { class: 'props' }, ...rows);
}

/** Everything the map needs to draw a base layer, whatever its origin. */
export type BaseSource =
  | { readonly kind: 'none' }
  | { readonly kind: 'offline'; readonly map: OfflineMap }
  | { readonly kind: 'online'; readonly id: string; readonly urlTemplate: string; readonly subdomains: string; readonly maxNativeZoom: number; readonly attribution: string };

export interface MapLabels {
  readonly zoomIn: string;
  readonly zoomOut: string;
  readonly noBaseMap: string;
}

export interface MapView {
  readonly map: L.Map;
  showFix(fix: Fix, follow?: boolean): void;
  setLiveTrack(points: readonly L.LatLngTuple[]): void;
  extendLiveTrack(point: L.LatLngTuple): void;
  showTrack(points: readonly LatLonPoint[]): void;
  setWaypoints(wps: readonly Waypoint[], onOpen: (wp: Waypoint) => void): void;
  setMeasurements(ms: readonly Measurement[]): void;
  setImportedLayer(id: string, data: GeoJsonFeatureCollection | null): void;
  fitLayer(id: string): void;
  setBase(source: BaseSource): void;
  setLabels(labels: MapLabels): void;
  fitTo(points: readonly LatLonPoint[]): void;
  center(): LatLonPoint;
  viewport(): { bounds: Bounds; zoom: number };
  readonly draft: L.LayerGroup;
  destroy(): void;
}

export function createMap(container: HTMLElement, initialLabels: MapLabels): MapView {
  let labels = initialLabels;
  const map = L.map(container, {
    center: DEFAULT_VIEW,
    zoom: DEFAULT_ZOOM,
    zoomControl: false,
    attributionControl: true,
    preferCanvas: true,
    maxZoom: 20,
  });
  map.attributionControl.setPrefix(false);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  let zoom = L.control.zoom({ position: 'bottomright', zoomInTitle: labels.zoomIn, zoomOutTitle: labels.zoomOut }).addTo(map);

  // circleMarker avoids Leaflet's default PNG icons, whose URLs break under bundling.
  const position = L.circleMarker(DEFAULT_VIEW, { radius: 8, color: '#fff', weight: 3, fillColor: '#1a73e8', fillOpacity: 1 });
  const accuracy = L.circle(DEFAULT_VIEW, { radius: 0, weight: 1, color: '#1a73e8', fillOpacity: 0.12, interactive: false });
  const live = L.polyline([], { color: COLORS.live, weight: 4 }).addTo(map);
  const shownTrack = L.polyline([], { color: COLORS.track, weight: 4, dashArray: '1 0' }).addTo(map);
  const waypoints = L.layerGroup().addTo(map);
  const measurements = L.layerGroup().addTo(map);
  const draft = L.layerGroup().addTo(map);
  const imported = new Map<string, L.GeoJSON>();
  let base: L.TileLayer | null = null;
  let baseSource: BaseSource = { kind: 'none' };
  let baseAttribution = escapeHtml(labels.noBaseMap);
  map.attributionControl.addAttribution(baseAttribution);

  const applyBase = (source: BaseSource) => {
    base?.remove();
    base = null;
    baseSource = source;
    map.attributionControl.removeAttribution(baseAttribution);
    baseAttribution = escapeHtml(
      source.kind === 'none' ? labels.noBaseMap : source.kind === 'offline' ? source.map.attribution || source.map.name : source.attribution,
    );
    map.attributionControl.addAttribution(baseAttribution);
    if (source.kind === 'online') {
      base = L.tileLayer(onlineTileTemplate(source.id, source.urlTemplate), {
        subdomains: source.subdomains || 'abc',
        maxNativeZoom: source.maxNativeZoom,
        maxZoom: 20,
        // Don't send the app origin as Referer path details; host-only is enough for providers.
        referrerPolicy: 'strict-origin-when-cross-origin',
      });
    } else if (source.kind === 'offline') {
      const m = source.map;
      const bounds = m.bounds ? L.latLngBounds([m.bounds[1], m.bounds[0]], [m.bounds[3], m.bounds[2]]) : null;
      base = L.tileLayer(tileUrlTemplate(m.id), {
        minNativeZoom: m.minZoom,
        maxNativeZoom: m.maxZoom,
        maxZoom: 20,
        ...(bounds ? { bounds } : {}),
      });
      if (bounds && !map.getBounds().intersects(bounds)) map.fitBounds(bounds);
    }
    base?.addTo(map).bringToBack();
  };

  const fit = (pts: readonly LatLonPoint[]) => {
    if (pts.length === 0) return;
    if (pts.length === 1) map.setView(ll(pts[0]!), Math.max(map.getZoom(), 16));
    else map.fitBounds(L.latLngBounds(pts.map(ll)), { padding: [32, 32], maxZoom: 17 });
  };

  return {
    map,
    draft,
    showFix(fix, follow = true) {
      const p: L.LatLngTuple = [fix.lat, fix.lon];
      position.setLatLng(p).addTo(map);
      accuracy.setLatLng(p).setRadius(fix.acc ?? 0).addTo(map);
      if (follow) map.setView(p, Math.max(map.getZoom(), 15));
    },
    setLiveTrack(points) {
      live.setLatLngs([...points]);
    },
    extendLiveTrack(point) {
      live.addLatLng(point);
    },
    showTrack(points) {
      shownTrack.setLatLngs(points.map(ll));
      fit(points);
    },
    setWaypoints(wps, onOpen) {
      waypoints.clearLayers();
      for (const wp of wps) {
        L.circleMarker(ll(wp), { radius: 7, color: '#fff', weight: 2, fillColor: COLORS.waypoint, fillOpacity: 1 })
          .bindTooltip(h('span', {}, wp.name || '•'), { direction: 'top', offset: [0, -6] })
          .on('click', () => onOpen(wp))
          .addTo(waypoints);
      }
    },
    setMeasurements(ms) {
      measurements.clearLayers();
      for (const m of ms) {
        const style = { color: COLORS.measure, weight: 3 };
        const layer = m.kind === 'polygon' ? L.polygon(m.points.map(ll), { ...style, fillOpacity: 0.15 }) : L.polyline(m.points.map(ll), style);
        layer.bindTooltip(h('span', {}, m.name), { sticky: true }).addTo(measurements);
      }
    },
    setImportedLayer(id, data) {
      imported.get(id)?.remove();
      imported.delete(id);
      if (!data) return;
      const layer = L.geoJSON(data as unknown as GeoJSON.GeoJsonObject, {
        style: { color: COLORS.layer, weight: 2, fillOpacity: 0.1 },
        pointToLayer: (_f, latlng) => L.circleMarker(latlng, { radius: 6, color: '#fff', weight: 2, fillColor: COLORS.layer, fillOpacity: 1 }),
        onEachFeature: (f, layer) => {
          const props = (f.properties ?? {}) as Record<string, unknown>;
          if (Object.keys(props).length > 0) layer.bindPopup(propertiesPopup(props));
        },
      }).addTo(map);
      imported.set(id, layer);
    },
    fitLayer(id) {
      const b = imported.get(id)?.getBounds();
      if (b?.isValid()) map.fitBounds(b, { padding: [24, 24], maxZoom: 17 });
    },
    setBase(source) {
      const same =
        source.kind === baseSource.kind &&
        (source.kind === 'none' ||
          (source.kind === 'online' && baseSource.kind === 'online' && source.id === baseSource.id && source.urlTemplate === baseSource.urlTemplate) ||
          (source.kind === 'offline' && baseSource.kind === 'offline' && source.map.id === baseSource.map.id));
      // Rebuilding an identical layer would flash the map and refetch tiles on every refresh().
      if (!same) applyBase(source);
    },
    setLabels(next) {
      labels = next;
      zoom.remove();
      zoom = L.control.zoom({ position: 'bottomright', zoomInTitle: labels.zoomIn, zoomOutTitle: labels.zoomOut }).addTo(map);
      if (baseSource.kind === 'none') applyBase(baseSource);
    },
    fitTo: fit,
    center() {
      const c = map.getCenter();
      return { lat: c.lat, lon: c.lng };
    },
    viewport() {
      const b = map.getBounds();
      return { bounds: { west: b.getWest(), south: b.getSouth(), east: b.getEast(), north: b.getNorth() }, zoom: map.getZoom() };
    },
    destroy() {
      map.remove();
    },
  };
}
