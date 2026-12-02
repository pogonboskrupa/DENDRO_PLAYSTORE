import type { OfflineMap, OnlineMap } from '../core/storage/schema';
import type { BaseSource } from './map';

/**
 * Built-in online base maps. Only sources whose terms allow use in a paid app may be listed
 * here (docs/DECISIONS.md D15). Google/Esri/Bing are NOT allowed; users can add any XYZ source
 * themselves via "Dodaj online kartu", which keeps those URLs out of the shipped code.
 */
export interface BuiltinBasemap {
  readonly id: string;
  readonly name: string;
  readonly urlTemplate: string;
  readonly subdomains: string;
  readonly maxNativeZoom: number;
  /** Plain text; escaped before Leaflet sees it. */
  readonly attribution: string;
}

export const OPENTOPOMAP: BuiltinBasemap = {
  id: 'builtin-opentopomap',
  name: 'OpenTopoMap (topografska)',
  urlTemplate: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
  subdomains: 'abc',
  maxNativeZoom: 17,
  attribution: 'Karta: © OpenTopoMap (CC-BY-SA) · Podaci: © OpenStreetMap saradnici, SRTM',
};

export const BUILTIN_BASEMAPS: readonly BuiltinBasemap[] = [OPENTOPOMAP];

/** Used when the user has never chosen a base map. */
export const DEFAULT_BASEMAP_ID = OPENTOPOMAP.id;

export type UrlCheck =
  | { readonly ok: true; readonly template: string }
  | { readonly ok: false; readonly reason: 'https' | 'placeholders' | 'host' | 'format' };

/**
 * Validates a user-entered XYZ template. https only: the WebView blocks mixed content anyway,
 * and http would leak the viewed area in clear text.
 */
export function checkTileUrl(input: string): UrlCheck {
  const template = input.trim();
  if (!/^https:\/\//i.test(template)) return { ok: false, reason: 'https' };
  if (!/\{z\}/.test(template) || !/\{x\}/.test(template) || !/\{-?y\}/.test(template)) return { ok: false, reason: 'placeholders' };
  let url: URL;
  try {
    url = new URL(template.replace(/\{(-?[a-z]+)\}/gi, '0').replace(/\{s\}/g, 'a'));
  } catch {
    return { ok: false, reason: 'format' };
  }
  const host = url.hostname.toLowerCase();
  if (host === 'localhost' || host.endsWith('.localhost') || /^[\d.]+$/.test(host) || host.includes(':')) return { ok: false, reason: 'host' };
  if (template.length > 500) return { ok: false, reason: 'format' };
  return { ok: true, template };
}

export const SUBDOMAINS_RE = /^[A-Za-z0-9]{1,8}$/;

export function newOnlineMap(id: string, name: string, template: string, maxZoom: number, subdomains = 'abc', now = Date.now()): OnlineMap {
  const host = new URL(template.replace(/\{(-?[a-z]+)\}/gi, '0')).hostname;
  return {
    id,
    name: name.trim().slice(0, 200) || host,
    urlTemplate: template,
    maxZoom: Math.max(1, Math.min(22, Math.round(maxZoom))),
    ...(SUBDOMAINS_RE.test(subdomains) && subdomains !== 'abc' ? { subdomains } : {}),
    attribution: host,
    createdAt: now,
  };
}

/** Every online source that may be requested; the native tile cache only serves registered ones. */
export function cacheableSources(online: readonly OnlineMap[]): { id: string; urlTemplate: string; subdomains: string }[] {
  return [
    ...BUILTIN_BASEMAPS.map((b) => ({ id: b.id, urlTemplate: b.urlTemplate, subdomains: b.subdomains })),
    ...online.map((m) => ({ id: m.id, urlTemplate: m.urlTemplate, subdomains: m.subdomains ?? 'abc' })),
  ];
}


/**
 * Maps the stored choice to a drawable source. undefined = never chosen → default;
 * '' = user explicitly chose "no base map"; a vanished id (deleted map) → default.
 */
export function resolveBase(
  activeId: string | undefined,
  online: readonly OnlineMap[],
  offline: readonly OfflineMap[],
): BaseSource {
  if (activeId === '') return { kind: 'none' };
  const builtin = BUILTIN_BASEMAPS.find((b) => b.id === activeId);
  if (builtin) return { kind: 'online', ...pickBuiltin(builtin) };
  const custom = online.find((m) => m.id === activeId);
  if (custom) {
    return { kind: 'online', id: custom.id, urlTemplate: custom.urlTemplate, subdomains: custom.subdomains ?? 'abc', maxNativeZoom: custom.maxZoom, attribution: custom.attribution };
  }
  const off = offline.find((m) => m.id === activeId && m.kind === 'raster');
  if (off) return { kind: 'offline', map: off };
  return { kind: 'online', ...pickBuiltin(OPENTOPOMAP) };
}

const pickBuiltin = (b: BuiltinBasemap) => ({
  id: b.id,
  urlTemplate: b.urlTemplate,
  subdomains: b.subdomains,
  maxNativeZoom: b.maxNativeZoom,
  attribution: b.attribution,
});
