import { byId } from './dom';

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

export function showAbout(): void {
  byId('dlg-about', HTMLDialogElement).showModal();
}
