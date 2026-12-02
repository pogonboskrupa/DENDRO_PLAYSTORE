import type { OnlineMap } from '../core/storage/schema';
import { formatBytes, type App } from './context';
import { openDialog } from '../ui/dialogs';
import { toast } from '../ui/dom';
import { h } from '../ui/h';
import { planAreaDownload, prefetchTiles } from '../map/onlineCache';

/** Downloads the visible area (current zoom + up to two finer levels) of a user-added online map. */
export async function downloadVisibleArea(app: App, source: OnlineMap): Promise<void> {
  const { t } = app;
  const { bounds, zoom } = app.view.viewport();
  const plan = planAreaDownload(bounds, zoom, source.maxZoom);
  if (!plan) {
    toast(t('maps.download.tooBig'));
    return;
  }
  const answer = await openDialog(
    t('maps.download.title'),
    [
      h('p', {}, source.name),
      h('p', {}, t('maps.download.body', { count: plan.count, size: formatBytes(plan.estimatedBytes), min: plan.zMin, max: plan.zMax })),
      h('p', { class: 'warn' }, t('maps.download.terms')),
    ],
    [
      { value: 'cancel', label: t('action.cancel') },
      { value: 'go', label: t('maps.download.start'), primary: true },
    ],
  );
  if (answer !== 'go') return;

  const abort = new AbortController();
  const progress = h('progress', { max: plan.count, value: 0 });
  const label = h('p', { role: 'status' }, t('maps.download.progress', { done: 0, total: plan.count }));
  const dialog = h(
    'dialog',
    {},
    h('form', { method: 'dialog' },
      h('h2', {}, t('maps.download.title')),
      progress,
      label,
      h('menu', {}, h('button', { value: 'cancel', onclick: () => abort.abort() }, t('action.cancel'))),
    ),
  );
  // Esc must cancel the download too, not just hide the dialog.
  dialog.addEventListener('cancel', () => abort.abort());
  document.body.append(dialog);
  dialog.showModal();
  try {
    const result = await prefetchTiles(source.id, plan.tiles(), plan.count, abort.signal, (p) => {
      progress.value = p.done;
      label.textContent = t('maps.download.progress', { done: p.done, total: p.total });
    });
    toast(abort.signal.aborted ? t('maps.download.cancelled') : t('maps.download.done', { ok: result.done - result.failed, failed: result.failed }));
  } finally {
    dialog.remove();
  }
  await app.refresh();
}
