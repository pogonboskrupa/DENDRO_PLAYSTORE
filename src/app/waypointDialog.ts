import { getCurrentFix } from '../core/platform/location';
import type { Waypoint } from '../core/storage/schema';
import { downscaleToJpeg } from '../features/photo';
import { deleteWaypoint, removeDroppedPhotos, saveWaypoint } from '../features/waypointRepo';
import { confirmDialog, openDialog } from '../ui/dialogs';
import { toast } from '../ui/dom';
import { h } from '../ui/h';
import { describeError, type App } from './context';
import { getLastFix, rememberFix } from './recording';

const FRESH_FIX_MS = 60_000;

/** Best position without blocking: recent fix → quick GPS fix (if consented) → map centre. */
async function initialPosition(app: App): Promise<{ lat: number; lon: number; ele?: number }> {
  const last = getLastFix();
  if (last && Date.now() - last.t < FRESH_FIX_MS) return last;
  if (app.settings.locationDisclosureAccepted) {
    try {
      const fix = await getCurrentFix(6000);
      rememberFix(fix);
      return fix;
    } catch {
      // fall through to map centre
    }
  }
  return app.view.center();
}

export async function openWaypointEditor(app: App, existing?: Waypoint): Promise<void> {
  const { t } = app;
  const pos = existing ?? (await initialPosition(app));
  let ele = pos.ele;
  if (ele === undefined && app.dem) ele = (await app.dem.elevation(pos)) ?? undefined;
  const count = await app.db.count('waypoints');

  const original = existing?.photos ?? [];
  let photos = [...original];
  const added: string[] = [];
  const objectUrls: string[] = [];

  const name = h('input', { type: 'text', class: 'field', maxlength: 500, value: existing?.name ?? t('waypoint.defaultName', { n: count + 1 }), 'aria-label': t('waypoint.name') });
  const note = h('textarea', { class: 'field', rows: 3, maxlength: 10_000, 'aria-label': t('waypoint.note') });
  note.value = existing?.note ?? '';
  const thumbs = h('div', { class: 'thumbs' });

  const renderThumbs = async () => {
    thumbs.replaceChildren();
    for (const p of photos) {
      const url = await app.photos.url(p);
      if (url.startsWith('blob:')) objectUrls.push(url);
      thumbs.append(
        h(
          'figure',
          {},
          h('img', { src: url, alt: '' }),
          h('button', {
            type: 'button',
            class: 'thumb-remove',
            'aria-label': t('waypoint.removePhoto'),
            onclick: () => {
              photos = photos.filter((x) => x !== p);
              void renderThumbs();
            },
          }, '×'),
        ),
      );
    }
  };

  const fileInput = h('input', { type: 'file', accept: 'image/*', hidden: true });
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    try {
      const saved = await app.photos.save(await downscaleToJpeg(file));
      added.push(saved);
      photos.push(saved);
      await renderThumbs();
    } catch (err) {
      toast(t('waypoint.photoError', { reason: describeError(t, err) }));
    }
  });
  await renderThumbs();

  const body: Node[] = [
    h('p', { class: 'muted' }, t('waypoint.position', { lat: pos.lat.toFixed(6), lon: pos.lon.toFixed(6) }), ele !== undefined ? ` · ${t('waypoint.elevation', { ele: Math.round(ele) })}` : ''),
    h('label', {}, t('waypoint.name'), name),
    h('label', {}, t('waypoint.note'), note),
    thumbs,
    fileInput,
    h('button', { type: 'button', class: 'secondary', onclick: () => fileInput.click() }, `📷 ${t('waypoint.addPhoto')}`),
  ];
  const actions = [
    ...(existing ? [{ value: 'delete', label: t('action.delete'), danger: true }] : []),
    { value: 'cancel', label: t('action.cancel') },
    { value: 'save', label: t('action.save'), primary: true },
  ];

  const result = await openDialog(t('waypoint.title'), body, actions, 'wide');
  objectUrls.forEach((u) => URL.revokeObjectURL(u));
  try {
    if (result === 'save') {
      await saveWaypoint(app.db, { lat: pos.lat, lon: pos.lon, ...(ele !== undefined ? { ele } : {}), name: name.value, note: note.value, photos }, existing?.id);
      await removeDroppedPhotos(app.photos, original, photos);
      // Added-then-removed photos in this session are not in `original`; clean them too.
      await removeDroppedPhotos(app.photos, added, photos);
    } else if (result === 'delete' && existing) {
      if (await confirmDialog(t, t('confirm.delete', { name: existing.name }))) {
        await deleteWaypoint(app.db, app.photos, existing.id);
      }
    } else {
      await removeDroppedPhotos(app.photos, added, []);
    }
  } catch (err) {
    toast(describeError(t, err));
  }
  await app.refresh();
}
