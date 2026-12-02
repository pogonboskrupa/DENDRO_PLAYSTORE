export function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const el = document.getElementById(id);
  if (!(el instanceof type)) throw new Error(`#${id} missing or not a ${type.name}`);
  return el;
}

/** Applies data-i18n keys. textContent only: translations are never parsed as HTML. */
export function applyTranslations(root: ParentNode, translate: (key: string) => string): void {
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n]')) {
    const key = el.dataset['i18n'];
    if (key) el.textContent = translate(key);
  }
  for (const el of root.querySelectorAll<HTMLElement>('[data-i18n-title]')) {
    const key = el.dataset['i18nTitle'];
    if (key) {
      el.title = translate(key);
      el.setAttribute('aria-label', el.title);
    }
  }
}

const queue: { message: string; ms: number }[] = [];
let showing = false;

/** Queued, so a later message (e.g. backup reminder) never hides an earlier one (e.g. track recovered). */
export function toast(message: string, ms = 4000): void {
  if (queue.some((q) => q.message === message)) return;
  queue.push({ message, ms });
  if (!showing) showNext();
}

function showNext(): void {
  const next = queue.shift();
  const el = byId('toast', HTMLDivElement);
  if (!next) {
    showing = false;
    el.hidden = true;
    return;
  }
  showing = true;
  el.textContent = next.message;
  el.hidden = false;
  // Shorter while others wait, so a burst of messages doesn't take forever.
  setTimeout(showNext, queue.length > 0 ? Math.min(next.ms, 2500) : next.ms);
}
