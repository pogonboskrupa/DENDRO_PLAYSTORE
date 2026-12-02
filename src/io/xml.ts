import { ImportError } from './limits';

export function escapeXml(s: string): string {
  return s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);
}

/** DOMParser never fetches external entities or DTDs, so this is safe for untrusted input. */
export function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) throw new ImportError('invalid', 'Malformed XML');
  return doc;
}

/** Namespace-agnostic: GPX 1.0/1.1 and KML 2.2 files use different (or no) default namespaces. */
export const children = (el: Element | Document, local: string): Element[] =>
  Array.from(el.getElementsByTagName('*')).filter((c) => c.localName === local);

export const directChildren = (el: Element, local: string): Element[] =>
  Array.from(el.children).filter((c) => c.localName === local);

export const childText = (el: Element, local: string): string | undefined => {
  const c = directChildren(el, local)[0];
  const t = c?.textContent?.trim();
  return t ? t : undefined;
};

export const num = (s: string | null | undefined): number | undefined => {
  if (s === null || s === undefined || s.trim() === '') return undefined;
  const n = Number(s);
  return Number.isFinite(n) ? n : undefined;
};
