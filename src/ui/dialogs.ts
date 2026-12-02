import type { Translator } from '../core/i18n';
import { byId } from './dom';
import { h } from './h';

/**
 * Prominent disclosure (Play User Data policy): must be shown in-app, before the runtime
 * permission prompt, and require an explicit affirmative action.
 */
export function showLocationDisclosure(): Promise<boolean> {
  const dialog = byId('dlg-location', HTMLDialogElement);
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'accept'), { once: true });
    dialog.returnValue = '';
    dialog.showModal();
  });
}

export function showSettings(): void {
  byId('dlg-settings', HTMLDialogElement).showModal();
}

export interface DialogAction {
  readonly value: string;
  readonly label: string;
  readonly primary?: boolean;
  readonly danger?: boolean;
}

/** Builds a throw-away <dialog>; resolves with the chosen action value ('' on Esc/backdrop). */
export function openDialog(title: string, body: readonly Node[], actions: readonly DialogAction[], className = ''): Promise<string> {
  const form = h(
    'form',
    { method: 'dialog' },
    h('h2', {}, title),
    ...body,
    h(
      'menu',
      {},
      ...actions.map((a) => h('button', { value: a.value, class: a.primary ? 'primary' : a.danger ? 'danger' : '' }, a.label)),
    ),
  );
  const dialog = h('dialog', { class: className }, form);
  document.body.append(dialog);
  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        resolve(dialog.returnValue);
        dialog.remove();
      },
      { once: true },
    );
    dialog.showModal();
  });
}

export async function confirmDialog(t: Translator, message: string, confirmLabel = t('action.delete')): Promise<boolean> {
  const r = await openDialog(message, [], [
    { value: 'cancel', label: t('action.cancel') },
    { value: 'ok', label: confirmLabel, danger: true },
  ]);
  return r === 'ok';
}

export async function promptDialog(t: Translator, title: string, value: string): Promise<string | null> {
  const input = h('input', { type: 'text', value, maxlength: 500, class: 'field', 'aria-label': title });
  const r = openDialog(title, [input], [
    { value: 'cancel', label: t('action.cancel') },
    { value: 'ok', label: t('action.save'), primary: true },
  ]);
  queueMicrotask(() => input.select());
  return (await r) === 'ok' ? input.value.trim() || value : null;
}

export async function chooseDialog(t: Translator, title: string, options: readonly { value: string; label: string }[]): Promise<string | null> {
  const r = await openDialog(title, [], [...options.map((o) => ({ ...o, primary: true })), { value: '', label: t('action.cancel') }], 'choice');
  return r || null;
}
