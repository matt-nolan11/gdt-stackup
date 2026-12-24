import { SOURCES, SOURCE_NOTE, type Source, type SourceId } from '@gdt-stackup/engine';
import { h } from './dom.ts';

/** One shared popup. Hover or focus previews it; a click or tap keeps it open so its links can be used. */
const popup = h('div', { class: 'source-popup', id: 'source-popup', role: 'dialog', 'aria-label': 'Sources', hidden: true });
let owner: HTMLElement | null = null, pinned = false, timer = 0;

const links = (s: Source) => h('ul', { class: 'links' }, ...s.links.map((l) => h('li', {}, h('a', { href: l.url, target: '_blank', rel: 'noopener noreferrer' }, l.label))));

export const closeSources = () => hide();
function hide(refocus = false): void {
  clearTimeout(timer);
  popup.hidden = true;
  owner?.setAttribute('aria-expanded', 'false');
  if (refocus) owner?.focus();
  owner = null; pinned = false;
}
function show(button: HTMLElement, ids: SourceId[]): void {
  clearTimeout(timer);
  if (owner !== button) {
    owner?.setAttribute('aria-expanded', 'false');
    popup.replaceChildren(...ids.map((id) => h('section', {}, h('h4', {}, SOURCES[id].standard), h('p', {}, `${SOURCES[id].provides}.`), links(SOURCES[id]))),
      h('a', { class: 'more', href: '#sources', onclick: (e: Event) => { e.preventDefault(); hide(); document.dispatchEvent(new Event('sources')); } }, 'How these were checked'));
    button.after(popup); // next in tab order after its icon
    owner = button;
  }
  button.setAttribute('aria-expanded', 'true');
  popup.hidden = false;
  const b = button.getBoundingClientRect(), p = popup.getBoundingClientRect(), gap = 6, edge = 10;
  const above = b.bottom + gap + p.height > innerHeight - edge && b.top - gap - p.height > edge;
  popup.style.left = `${Math.max(edge, Math.min(b.left - 12, document.documentElement.clientWidth - p.width - edge))}px`;
  popup.style.top = `${above ? b.top - gap - p.height : b.bottom + gap}px`;
}
const later = () => { if (!pinned) { clearTimeout(timer); timer = window.setTimeout(() => hide(), 220); } };

popup.addEventListener('pointerenter', () => clearTimeout(timer));
popup.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') later(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && owner) hide(true); });
document.addEventListener('pointerdown', (e) => { if (owner && !popup.contains(e.target as Node) && !owner.contains(e.target as Node)) hide(); });
document.addEventListener('focusin', (e) => { if (owner && !popup.contains(e.target as Node) && e.target !== owner) hide(); });
addEventListener('scroll', () => { if (owner) hide(); }, { passive: true, capture: true });
addEventListener('resize', () => hide());

/** The info icon shown beside any value taken from a published table or formula. */
export function sourceIcon(ids: SourceId[], what: string): HTMLElement | null {
  if (!ids.length) return null;
  const b = h('button', { type: 'button', class: 'info', 'aria-label': `Sources for ${what}`, 'aria-expanded': 'false', 'aria-haspopup': 'dialog' }, 'i');
  b.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse' && !(pinned && owner !== b)) show(b, ids); });
  b.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') later(); });
  b.addEventListener('click', () => { if (owner === b && pinned) hide(); else { show(b, ids); pinned = true; } });
  return b;
}

/** The full reference list, with the ones this project uses first. */
export function sourceList(used: SourceId[]): HTMLElement {
  const entry = (s: Source) => h('div', { class: 'source', id: `source-${s.id}` }, h('h3', {}, s.standard), h('p', {}, `${s.provides}.`), links(s), h('p', { class: 'quiet' }, s.checked));
  const rest = Object.values(SOURCES).filter((s) => !used.includes(s.id as SourceId));
  return h('section', { class: 'block', id: 'sources' }, h('h2', {}, 'Sources'), h('p', {}, SOURCE_NOTE),
    used.length ? h('div', { class: 'source-grid' }, ...used.map((id) => entry(SOURCES[id]))) : h('p', {}, 'This project enters every size directly, so its results use no published tables.'),
    rest.length > 0 && h('details', {}, h('summary', {}, `${rest.length} more this project does not use`), h('div', { class: 'source-grid' }, ...rest.map(entry))));
}
