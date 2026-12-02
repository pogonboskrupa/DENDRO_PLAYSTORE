import { APP_NAME } from '../config/app';
import { blobToBytes } from '../core/bytes';
import type { MessageKey, Translator } from '../core/i18n';
import type { OnlineMap } from '../core/storage/schema';
import { BUILTIN_BASEMAPS, checkTileUrl, newOnlineMap, resolveBase, SUBDOMAINS_RE } from '../map/basemaps';
import { listWaypoints } from '../features/waypointRepo';
import { measure } from '../features/measure';
import { formatArea, formatDistance } from '../geo/geo';
import { backupDue, createBackup, restoreBackup } from '../io/backup';
import { safeFileName } from '../io/collect';
import { importGeoFile } from '../io/importer';
import { MIME, pickFile, shareFile } from '../io/share';
import { importOfflineMap, OfflineMaps, offlineMapsSupported, removeOfflineMap } from '../map/offlineMaps';
import { DEFAULT_TILE_CACHE_MB, OnlineTiles, TILE_CACHE_LIMITS_MB, tileCacheSupported } from '../map/onlineCache';
import { downloadVisibleArea } from './tileDownload';
import { deleteTrack, getTrackPoints, listTracks, newId, renameTrack } from '../rec/trackRepo';
import { trackStats } from '../rec/trackStats';
import { confirmDialog, openDialog, promptDialog } from '../ui/dialogs';
import { byId, toast } from '../ui/dom';
import { h } from '../ui/h';
import { describeError, formatBytes, formatDuration, isCancelled, type App } from './context';
import { exportSelection } from './exporting';
import { showProfile } from './profileDialog';
import { openWaypointEditor } from './waypointDialog';

export const TABS = ['tracks', 'waypoints', 'measurements', 'layers', 'maps', 'backup'] as const;
export type Tab = (typeof TABS)[number];

const tabLabel: Record<Tab, MessageKey> = {
  tracks: 'tab.tracks',
  waypoints: 'tab.waypoints',
  measurements: 'tab.measurements',
  layers: 'tab.layers',
  maps: 'tab.maps',
  backup: 'tab.backup',
};

export interface Sheet {
  open(tab?: Tab): Promise<void>;
  close(): void;
  readonly isOpen: boolean;
  render(): Promise<void>;
}

const btn = (label: string, onclick: () => unknown, cls = '') =>
  h('button', { type: 'button', class: cls, onclick: () => void onclick() }, label);

async function addOnlineMapDialog(t: Translator): Promise<OnlineMap | null> {
  const name = h('input', { type: 'text', class: 'field', maxlength: 200, 'aria-label': t('maps.addOnline.name') });
  const url = h('input', { type: 'url', class: 'field', maxlength: 500, placeholder: 'https://…/{z}/{x}/{y}.png', 'aria-label': t('maps.addOnline.url'), autocapitalize: 'off', spellcheck: 'false' });
  const maxZoom = h('input', { type: 'number', class: 'field', min: 1, max: 22, value: 19, 'aria-label': t('maps.addOnline.maxZoom') });
  const subdomains = h('input', { type: 'text', class: 'field', maxlength: 8, value: 'abc', autocapitalize: 'off', spellcheck: 'false', 'aria-label': t('maps.addOnline.subdomains') });
  const error = h('p', { class: 'warn', role: 'alert', hidden: true });
  const reasons = { https: 'maps.url.https', placeholders: 'maps.url.placeholders', host: 'maps.url.host', format: 'maps.url.format' } as const;
  for (;;) {
    const r = await openDialog(
      t('maps.addOnline.title'),
      [
        h('label', {}, t('maps.addOnline.name'), name),
        h('label', {}, t('maps.addOnline.url'), url),
        h('label', {}, t('maps.addOnline.maxZoom'), maxZoom),
        h('label', {}, t('maps.addOnline.subdomains'), subdomains),
        h('p', { class: 'muted' }, t('maps.addOnline.help')),
        error,
      ],
      [
        { value: 'cancel', label: t('action.cancel') },
        { value: 'save', label: t('action.save'), primary: true },
      ],
      'wide',
    );
    if (r !== 'save') return null;
    const check = checkTileUrl(url.value);
    if (check.ok && !SUBDOMAINS_RE.test(subdomains.value.trim())) {
      error.textContent = t('maps.url.subdomains');
      error.hidden = false;
      continue;
    }
    if (check.ok) return newOnlineMap(newId(), name.value, check.template, Number(maxZoom.value) || 19, subdomains.value.trim());
    // Reopen with the entered values and the reason, instead of silently discarding input.
    error.textContent = t(reasons[check.reason]);
    error.hidden = false;
  }
}

const row = (title: string, subtitle: string, ...actions: HTMLElement[]) =>
  h('li', { class: 'row' }, h('div', { class: 'row-text' }, h('strong', {}, title), h('span', { class: 'muted' }, subtitle)), h('div', { class: 'row-actions' }, ...actions));

export function createSheet(app: App, closeMap: () => void): Sheet {
  const root = byId('sheet', HTMLElement);
  let current: Tab = 'tracks';

  const confirmDelete = (name: string) => confirmDialog(app.t, app.t('confirm.delete', { name }));

  async function tracksTab(): Promise<Node[]> {
    const { t } = app;
    const tracks = await listTracks(app.db);
    const items = await Promise.all(
      tracks.map(async (tr) => {
        const pts = await getTrackPoints(app.db, tr.id);
        const s = trackStats(pts);
        const live = app.recorder.currentTrackId === tr.id;
        return row(
          `${live ? '● ' : ''}${tr.name}`,
          t('track.stats', { length: formatDistance(s.lengthM), duration: formatDuration(s.durationMs), ascent: Math.round(s.ascentM) }),
          btn(t('action.show'), () => (app.view.showTrack(pts), closeMap())),
          btn(t('action.profile'), () => showProfile(app, tr.name, pts)),
          btn(t('action.export'), () => exportSelection(app, tr.name, { trackIds: [tr.id], waypointIds: [], measurementIds: [] })),
          btn(t('action.rename'), async () => {
            const name = await promptDialog(t, t('action.rename'), tr.name);
            if (name) await renameTrack(app.db, tr.id, name);
            await app.refresh();
          }),
          live
            ? h('span')
            : btn(t('action.delete'), async () => {
                if (await confirmDelete(tr.name)) await deleteTrack(app.db, tr.id);
                await app.refresh();
              }, 'danger'),
        );
      }),
    );
    return [list(items)];
  }

  async function waypointsTab(): Promise<(Node | null)[]> {
    const { t } = app;
    const wps = await listWaypoints(app.db);
    return [
      h('div', { class: 'toolbar' },
        btn(`＋ ${t('waypoint.add')}`, () => openWaypointEditor(app), 'primary'),
        wps.length > 0 ? btn(t('export.all', { format: 'GPX/KMZ' }), () => exportSelection(app, `${APP_NAME} tacke`, { trackIds: [], measurementIds: [] })) : null,
      ),
      list(
        wps.map((wp) =>
          row(
            wp.name,
            `${wp.note.slice(0, 80)}${(wp.photos?.length ?? 0) > 0 ? ` · 📷 ${wp.photos!.length}` : ''}`,
            btn(t('action.show'), () => (app.view.fitTo([wp]), closeMap())),
            btn(t('action.edit'), () => openWaypointEditor(app, wp)),
          ),
        ),
      ),
    ];
  }

  async function measurementsTab(): Promise<Node[]> {
    const { t } = app;
    const ms = (await app.db.getAllFromIndex('measurements', 'byCreated')).reverse();
    return [
      list(
        ms.map((m) => {
          const r = measure(m.kind, m.points);
          return row(
            m.name,
            m.kind === 'polygon' ? `${formatArea(r.areaM2)} · ${formatDistance(r.perimeterM)}` : formatDistance(r.lengthM),
            btn(t('action.show'), () => (app.view.fitTo(m.points), closeMap())),
            m.kind === 'line' ? btn(t('action.profile'), () => showProfile(app, m.name, m.points)) : h('span'),
            btn(t('action.export'), () => exportSelection(app, m.name, { trackIds: [], waypointIds: [], measurementIds: [m.id] })),
            btn(t('action.delete'), async () => {
              if (await confirmDelete(m.name)) await app.db.delete('measurements', m.id);
              await app.refresh();
            }, 'danger'),
          );
        }),
      ),
    ];
  }

  async function layersTab(): Promise<Node[]> {
    const { t } = app;
    const layers = await app.db.getAll('layers');
    const doImport = async () => {
      const file = await pickFile('.gpx,.kml,.kmz,.geojson,.json,application/gpx+xml,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/geo+json,application/json');
      if (!file) return;
      try {
        const res = importGeoFile(file.name, await blobToBytes(file));
        await app.db.put('layers', {
          id: newId(),
          name: file.name.slice(0, 200),
          source: res.source,
          createdAt: Date.now(),
          visible: true,
          geojson: res.collection,
        });
        toast(t('layers.imported', { count: res.collection.features.length, skipped: res.skipped }));
        await app.refresh();
      } catch (err) {
        toast(t('layers.importError', { reason: describeError(t, err) }));
      }
    };
    return [
      h('div', { class: 'toolbar' }, btn(t('layers.import'), doImport, 'primary')),
      list(
        layers.map((l) => {
          const toggle = h('input', { type: 'checkbox', 'aria-label': t('layers.visible') });
          toggle.checked = l.visible;
          toggle.addEventListener('change', async () => {
            await app.db.put('layers', { ...l, visible: toggle.checked });
            await app.refresh();
          });
          return row(
            l.name,
            `${l.source.toUpperCase()} · ${l.geojson.features.length}`,
            h('label', { class: 'check' }, toggle, t('layers.visible')),
            btn(t('action.show'), () => (app.view.fitLayer(l.id), closeMap())),
            btn(t('action.delete'), async () => {
              if (await confirmDelete(l.name)) await app.db.delete('layers', l.id);
              await app.refresh();
            }, 'danger'),
          );
        }),
      ),
    ];
  }

  async function mapsTab(): Promise<Node[]> {
    const { t } = app;
    const maps = await app.db.getAll('maps');
    const online = await app.db.getAll('onlineMaps');
    const storedBase = await app.db.get('meta', 'activeBaseMap');
    // Same rule as resolveBase: never chosen → default; stale id → default.
    const base = resolveBase(typeof storedBase === 'string' ? storedBase : undefined, online, maps);
    const activeBase = base.kind === 'none' ? '' : base.kind === 'offline' ? base.map.id : base.id;
    const activeDem = String((await app.db.get('meta', 'activeDem')) ?? '');
    const progress = h('p', { class: 'muted', role: 'status' });

    const doImport = async () => {
      const handle = await OfflineMaps.addListener('importProgress', (p) => {
        progress.textContent = t('maps.importing', { percent: p.total > 0 ? `${Math.round((p.copied / p.total) * 100)} %` : formatBytes(p.copied) });
      });
      try {
        const m = await importOfflineMap(app.db);
        await app.db.put('meta', m.id, m.kind === 'dem' ? 'activeDem' : 'activeBaseMap');
        toast(t('maps.imported', { name: m.name }));
      } catch (err) {
        if (!isCancelled(err)) toast(t('maps.importError', { reason: describeError(t, err) }));
      } finally {
        await handle.remove();
        await app.refresh();
      }
    };

    const doAddOnline = async () => {
      const m = await addOnlineMapDialog(t);
      if (!m) return;
      await app.db.put('onlineMaps', m);
      await app.db.put('meta', m.id, 'activeBaseMap');
      toast(t('maps.addOnline.added', { name: m.name }));
      await app.refresh();
    };

    const radio = (group: 'activeBaseMap' | 'activeDem', id: string, label: string, checked: boolean) => {
      const r = h('input', { type: 'radio', name: group, value: id, 'aria-label': label });
      r.checked = checked;
      r.addEventListener('change', async () => {
        await app.db.put('meta', id, group);
        await app.refresh();
      });
      return r;
    };
    const del = (name: string, remove: () => Promise<void>) =>
      btn(t('action.delete'), async () => {
        if (!(await confirmDelete(name))) return;
        await remove();
        await app.refresh();
      }, 'danger');
    const choice = (group: 'activeBaseMap' | 'activeDem', id: string, title: string, subtitle: string, active: string, ...actions: HTMLElement[]) =>
      h('li', { class: 'row' }, h('label', { class: 'row-text choice' }, radio(group, id, title, active === id), h('span', {}, h('strong', {}, title), h('span', { class: 'muted' }, subtitle))), h('div', { class: 'row-actions' }, ...actions));

    const baseRows = [
      choice('activeBaseMap', '', t('maps.none'), '', activeBase),
      ...BUILTIN_BASEMAPS.map((b) => choice('activeBaseMap', b.id, b.name, t('maps.needsInternet'), activeBase)),
      ...online.map((m) =>
        choice('activeBaseMap', m.id, m.name, `${m.attribution} · ${t('maps.needsInternet')}`, activeBase, del(m.name, () => app.db.delete('onlineMaps', m.id))),
      ),
      ...maps
        .filter((m) => m.kind === 'raster')
        .map((m) =>
          choice('activeBaseMap', m.id, m.name, t('maps.zoom', { min: m.minZoom, max: m.maxZoom, size: formatBytes(m.sizeBytes) }), activeBase, del(m.name, () => removeOfflineMap(app.db, m.id))),
        ),
    ];
    const demRows = maps
      .filter((m) => m.kind === 'dem')
      .map((m) =>
        choice('activeDem', m.id, m.name, t('maps.zoom', { min: m.minZoom, max: m.maxZoom, size: formatBytes(m.sizeBytes) }), activeDem, del(m.name, async () => {
          await removeOfflineMap(app.db, m.id);
          if (activeDem === m.id) await app.db.delete('meta', 'activeDem');
        })),
      );

    const cacheSection = await cacheSectionFor(base.kind === 'online' ? online.find((m) => m.id === base.id) ?? null : null, base.kind === 'online' && base.id.startsWith('builtin-'));

    return [
      h('h3', {}, t('maps.base')),
      h('ul', { class: 'list' }, ...baseRows),
      h('div', { class: 'toolbar' },
        btn(`＋ ${t('maps.addOnline')}`, doAddOnline, 'primary'),
        offlineMapsSupported() ? btn(t('maps.import'), doImport) : null,
      ),
      offlineMapsSupported() ? progress : h('p', { class: 'muted' }, t('maps.unsupported')),
      ...cacheSection,
      h('h3', {}, t('maps.dem')),
      list(demRows),
    ].filter((n): n is HTMLElement => n !== null);
  }

  /** Cache size/limit/clear, plus area download when the active base map is a user-added online source. */
  async function cacheSectionFor(activeCustom: OnlineMap | null, activeIsBuiltin: boolean): Promise<HTMLElement[]> {
    const present = (nodes: (HTMLElement | null)[]): HTMLElement[] => nodes.filter((n): n is HTMLElement => n !== null);
    const { t } = app;
    if (!tileCacheSupported()) return [h('h3', {}, t('maps.cache.title')), h('p', { class: 'muted' }, t('maps.cache.unsupported'))];
    let sizeText = '—';
    try {
      sizeText = formatBytes((await OnlineTiles.stats()).sizeBytes);
    } catch {
      // stats are informational; the rest of the section still works
    }
    const stored = await app.db.get('meta', 'tileCacheLimitMb');
    const limit = typeof stored === 'number' ? stored : DEFAULT_TILE_CACHE_MB;
    const select = h('select', { class: 'field', 'aria-label': t('maps.cache.limit') },
      ...TILE_CACHE_LIMITS_MB.map((mb) => h('option', { value: String(mb), selected: mb === limit }, mb >= 1000 ? `${mb / 1000} GB` : `${mb} MB`)),
    );
    select.addEventListener('change', async () => {
      await app.db.put('meta', Number(select.value), 'tileCacheLimitMb');
      await app.refresh();
    });
    return present([
      h('h3', {}, t('maps.cache.title')),
      h('p', { class: 'muted' }, t('maps.cache.info')),
      h('p', {}, t('maps.cache.used', { size: sizeText })),
      h('label', {}, t('maps.cache.limit'), select),
      h('div', { class: 'toolbar' },
        btn(t('maps.cache.clear'), async () => {
          if (!(await confirmDialog(t, t('maps.cache.confirmClear'), t('maps.cache.clear')))) return;
          await OnlineTiles.clear();
          toast(t('maps.cache.cleared'));
          await render();
        }),
        activeCustom ? btn(`⬇ ${t('maps.download')}`, () => downloadVisibleArea(app, activeCustom), 'primary') : null,
      ),
      activeIsBuiltin ? h('p', { class: 'muted' }, t('maps.download.builtinHint')) : null,
    ]);
  }

  async function backupTab(): Promise<(Node | null)[]> {
    const { t } = app;
    const last = await app.db.get('meta', 'lastBackupAt');
    const lastAt = typeof last === 'number' ? last : null;
    const hasData = (await app.db.count('tracks')) + (await app.db.count('waypoints')) + (await app.db.count('measurements')) > 0;

    const doBackup = async () => {
      try {
        const { bytes, counts } = await createBackup(app.db, app.photos, __APP_VERSION__);
        const stamp = new Date().toISOString().slice(0, 10);
        await shareFile(safeFileName(`${APP_NAME} backup ${stamp}`, 'zip'), bytes, MIME.zip);
        await app.db.put('meta', Date.now(), 'lastBackupAt');
        toast(t('backup.created', { ...counts }));
      } catch (err) {
        toast(t('backup.error', { reason: describeError(t, err) }));
      }
      await render();
    };
    const doRestore = async () => {
      const file = await pickFile('.zip,application/zip');
      if (!file || !(await confirmDialog(t, t('backup.confirmRestore'), t('backup.restore')))) return;
      try {
        const counts = await restoreBackup(app.db, app.photos, await blobToBytes(file));
        toast(t('backup.restored', { ...counts }));
      } catch (err) {
        toast(t('backup.error', { reason: describeError(t, err) }));
      }
      await app.refresh();
    };

    return [
      backupDue(lastAt, Date.now(), hasData) ? h('p', { class: 'warn' }, t('backup.due')) : null,
      h('p', {}, lastAt ? t('backup.last', { date: new Date(lastAt).toLocaleString(app.locale) }) : t('backup.never')),
      h('p', { class: 'muted' }, t('backup.info')),
      h('div', { class: 'toolbar' }, btn(t('backup.create'), doBackup, 'primary'), btn(t('backup.restore'), doRestore)),
      h('h3', {}, t('export.title')),
      h('div', { class: 'toolbar' },
        btn(t('export.all', { format: 'KMZ' }), () => exportSelection(app, APP_NAME, {}, 'kmz')),
        btn(t('export.all', { format: 'GPX' }), () => exportSelection(app, APP_NAME, {}, 'gpx')),
      ),
    ];
  }

  function list(items: readonly HTMLElement[], showEmpty = true): HTMLElement {
    return items.length === 0 && showEmpty ? h('p', { class: 'muted' }, app.t('list.empty')) : h('ul', { class: 'list' }, ...items);
  }

  const builders: Record<Tab, () => Promise<(Node | null)[]>> = {
    tracks: tracksTab,
    waypoints: waypointsTab,
    measurements: measurementsTab,
    layers: layersTab,
    maps: mapsTab,
    backup: backupTab,
  };

  async function render(): Promise<void> {
    if (root.hidden) return;
    const nav = h(
      'nav',
      { class: 'tabs', role: 'tablist' },
      ...TABS.map((tab) =>
        h('button', {
          type: 'button',
          role: 'tab',
          'aria-selected': String(tab === current),
          'data-tab': tab,
          onclick: () => void open(tab),
        }, app.t(tabLabel[tab])),
      ),
      h('button', { type: 'button', class: 'sheet-close', 'aria-label': app.t('common.close'), onclick: () => close() }, '×'),
    );
    let content: (Node | null)[];
    try {
      content = await builders[current]();
    } catch (err) {
      content = [h('p', { class: 'warn' }, describeError(app.t, err))];
    }
    root.replaceChildren(nav, h('div', { class: 'sheet-body', role: 'tabpanel' }, ...content.filter((n): n is Node => n !== null)));
  }

  async function open(tab: Tab = current): Promise<void> {
    current = tab;
    root.hidden = false;
    await render();
  }

  function close(): void {
    root.hidden = true;
  }

  return {
    open,
    close,
    render,
    get isOpen() {
      return !root.hidden;
    },
  };
}
