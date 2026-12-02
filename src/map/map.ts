import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Fix } from '../core/platform/location';

// Geographic centre of BiH; used only until the first fix or saved view exists.
const DEFAULT_VIEW: L.LatLngTuple = [44.0, 17.8];
const DEFAULT_ZOOM = 8;

export interface MapView {
  readonly map: L.Map;
  showFix(fix: Fix): void;
  setTrack(points: readonly L.LatLngTuple[]): void;
  extendTrack(point: L.LatLngTuple): void;
  destroy(): void;
}

export function createMap(container: HTMLElement, emptyAttribution: string): MapView {
  const map = L.map(container, {
    center: DEFAULT_VIEW,
    zoom: DEFAULT_ZOOM,
    zoomControl: false,
    attributionControl: true,
    preferCanvas: true,
  });
  map.attributionControl.setPrefix(false).addAttribution(emptyAttribution);
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  L.control.zoom({ position: 'bottomright' }).addTo(map);

  // circleMarker avoids Leaflet's default PNG icons, whose URLs break under bundling.
  const position = L.circleMarker(DEFAULT_VIEW, {
    radius: 8,
    color: '#fff',
    weight: 3,
    fillColor: '#1a73e8',
    fillOpacity: 1,
  });
  const accuracy = L.circle(DEFAULT_VIEW, { radius: 0, weight: 1, color: '#1a73e8', fillOpacity: 0.12 });
  const track = L.polyline([], { color: '#d9480f', weight: 4 }).addTo(map);

  return {
    map,
    showFix(fix) {
      const ll: L.LatLngTuple = [fix.lat, fix.lon];
      position.setLatLng(ll).addTo(map);
      accuracy.setLatLng(ll).setRadius(fix.acc ?? 0).addTo(map);
      map.setView(ll, Math.max(map.getZoom(), 15));
    },
    setTrack(points) {
      track.setLatLngs([...points]);
    },
    extendTrack(point) {
      track.addLatLng(point);
    },
    destroy() {
      map.remove();
    },
  };
}
