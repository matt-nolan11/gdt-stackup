import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans-condensed/latin-400.css';
import '@fontsource/ibm-plex-sans-condensed/latin-600.css';
import './style.css';
import type { Project, ProjectResult } from '@gdt-stackup/engine';
import { h } from './dom.ts';
import { Editor } from './editor.ts';
import { guideView, type GuideId } from './guide.ts';
import { closeSources } from './sources.ts';
import { blank, items, results, type Draft, type Skipped } from './state.ts';
import { resultView } from './view.ts';

const examples = Object.entries(import.meta.glob<Project>('../../../examples/*.json', { eager: true, import: 'default' })).sort(([a], [b]) => a.localeCompare(b)).map(([, p]) => p);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const main = $('top'), file = $<HTMLInputElement>('file'), status = $('status'), toastBox = $('toast'), KEY = 'gdt-stackup:project';
const say = (t: string) => { status.textContent = t; };

let draft: Draft = structuredClone(examples[4]!) as unknown as Draft, view: 'edit' | 'results' | 'guide' = location.hash.startsWith('#guide') ? 'guide' : 'results', isNew = true;
let undone: string[] = [], past: string[] = [], lastField = '', shown: ProjectResult | null = null, skipped: Skipped[] = [], fatal: string[] | null = null, saveTimer = 0, toastTimer = 0;
try { const saved = localStorage.getItem(KEY); if (saved) { const p = JSON.parse(saved); if (p && typeof p === 'object') { draft = p; isNew = false; } } } catch { /* storage is optional */ }

function showGuide(id: GuideId): void {
  fatal = null; view = 'guide'; draw();
  const at = document.getElementById(`guide-${id}`);
  if (id === 'start') scrollTo(0, 0); else at?.scrollIntoView();
  at?.focus({ preventScroll: true });
}
function autosave(): void {
  isNew = false;
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* storage is optional */ } }, 250);
}
addEventListener('pagehide', () => { if (!isNew) try { localStorage.setItem(KEY, JSON.stringify(draft)); } catch { /* storage is optional */ } });

function toast(text: string): void {
  toastBox.replaceChildren(h('span', {}, text), h('button', { type: 'button', onclick: () => { step(past, undone); toastBox.hidden = true; } }, 'Undo'));
  toastBox.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { toastBox.hidden = true; }, 8000);
}
const editor = new Editor({
  draft: () => draft,
  edit: (field, change) => {
    if (field !== lastField) { past.push(JSON.stringify(draft)); if (past.length > 200) past.shift(); lastField = field; }
    undone = []; toastBox.hidden = true;
    change();
    autosave(); editor.refresh(); buttons();
  },
  redraw: () => draw(), toast,
});

function step(from: string[], to: string[]): void {
  const s = from.pop();
  if (s === undefined) return;
  to.push(JSON.stringify(draft));
  draft = JSON.parse(s); lastField = ''; toastBox.hidden = true;
  autosave(); draw();
}
function replace(next: Draft, to: typeof view): void {
  past.push(JSON.stringify(draft)); undone = []; lastField = '';
  draft = structuredClone(next); fatal = null; view = to; editor.selected = 'project';
  autosave(); draw(); scrollTo(0, 0);
}

function buttons(): void {
  $<HTMLButtonElement>('undo').disabled = !past.length;
  $<HTMLButtonElement>('redo').disabled = !undone.length;
  for (const v of ['edit', 'results', 'guide']) $(v).setAttribute('aria-pressed', String(view === v));
}
function draw(): void {
  closeSources();
  const active = document.activeElement as HTMLInputElement | null, path = active?.dataset?.path, caret = active?.selectionStart;
  if (fatal) main.replaceChildren(h('div', { class: 'intro' }, h('h1', {}, 'This project could not be opened'), h('ul', { class: 'problems' }, ...fatal.map((t) => h('li', {}, t))), h('p', {}, 'Your previous project is still here.'), h('button', { type: 'button', onclick: () => { fatal = null; draw(); } }, 'Back to it')));
  else if (view === 'guide') main.replaceChildren(guideView((n) => { replace(examples[n]! as unknown as Draft, 'results'); toast(`Opened ${examples[n]!.name}`); }));
  else if (view === 'edit') {
    main.replaceChildren(editor.view());
    editor.refresh();
    if (path) { const el = main.querySelector<HTMLInputElement>(`[data-path="${CSS.escape(path)}"]`); el?.focus({ preventScroll: true }); if (caret != null && el?.type === 'text') el.setSelectionRange(caret, caret); }
  } else {
    ({ result: shown, skipped } = results(draft));
    const left = skipped.length ? h('section', { class: 'left-out' }, h('h2', {}, `${skipped.length} unfinished item${skipped.length > 1 ? 's' : ''} left out`), h('ul', {}, ...skipped.map((s) => h('li', {}, s.path ? h('button', { type: 'button', class: 'plain', onclick: () => { view = 'edit'; editor.reveal(s.path); } }, s.label) : h('b', {}, s.label), s.message === 'is required' ? ' needs finishing' : `: ${s.message}`)))) : null;
    const nothing = !!shown && !shown.fits.length && !shown.patterns.length && !shown.stacks.length;
    const hello = isNew ? h('div', { class: 'note hello' }, h('p', {}, 'New here? This is a finished example. Read the guide for a quick start, or begin with your own parts.'), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'main', onclick: () => showGuide('start') }, 'Read the guide'), h('button', { type: 'button', onclick: () => $('new').click() }, 'New project'))) : null;
    main.replaceChildren(...(hello ? [hello] : []), ...(left ? [left] : []), ...(shown && !nothing ? resultView(shown) : [h('div', { class: 'intro' }, h('h1', {}, shown?.name ?? 'No results yet'), h('p', {}, items(draft, 'parts').length ? 'Add a fit or bolted joint between two parts to see results.' : 'Add parts and the mates that join them to see results.'), h('button', { type: 'button', class: 'main', onclick: () => { view = 'edit'; draw(); } }, 'Go to edit'))]));
  }
  buttons();
}

function download(data: BlobPart, type: string, extension: string): void {
  const url = URL.createObjectURL(new Blob([data], { type })), a = h('a', { href: url, download: `${String(draft.name ?? '').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim().slice(0, 80) || 'project'}.${extension}` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
async function report(kind: 'xlsx' | 'pdf'): Promise<void> {
  const r = results(draft);
  if (r.skipped.length || !r.result) { view = 'results'; draw(); scrollTo(0, 0); say('Finish or delete the unfinished items before exporting'); main.prepend(h('p', { class: 'note', role: 'alert' }, 'Finish or delete the unfinished items before exporting, so the report is complete.')); return; }
  try {
    const data = kind === 'pdf' ? (await import('@gdt-stackup/report/pdf')).pdfReport(r.result) : (await import('@gdt-stackup/report/excel')).excelReport(r.result);
    download(data as Uint8Array<ArrayBuffer>, kind === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', kind);
    say(`Exported ${kind === 'pdf' ? 'PDF' : 'Excel'}`);
  } catch (e) { main.prepend(h('p', { class: 'note', role: 'alert' }, `The report could not be created: ${(e as Error).message}`)); }
}

const menu = $<HTMLDetailsElement>('menu'), on = (id: string, run: () => void) => $(id).addEventListener('click', () => { menu.open = false; run(); });
$('examples').append(...examples.map((p) => h('button', { type: 'button', onclick: () => { menu.open = false; replace(p as unknown as Draft, 'results'); toast(`Opened ${p.name}`); } }, p.name)));
on('new', () => { replace(blank(), 'edit'); toast('Started a new project'); });
on('open', () => file.click());
on('save', () => { download(`${JSON.stringify(draft, null, 2)}\n`, 'application/json', 'json'); say('Saved project file'); });
on('excel', () => void report('xlsx'));
on('pdf', () => void report('pdf'));
on('edit', () => { fatal = null; view = 'edit'; draw(); });
on('results', () => { fatal = null; view = 'results'; draw(); });
on('guide', () => showGuide('start'));
document.addEventListener('guide', (e) => showGuide((e as CustomEvent<GuideId>).detail));
on('undo', () => step(past, undone));
on('redo', () => step(undone, past));
document.addEventListener('sources', () => { if (view !== 'results') { view = 'results'; draw(); } document.getElementById('sources')?.scrollIntoView(); });
document.addEventListener('pointerdown', (e) => { if (menu.open && !menu.contains(e.target as Node)) menu.open = false; });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && menu.open) { menu.open = false; menu.querySelector('summary')!.focus(); }
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'z' || k === 'y') { e.preventDefault(); if (k === 'y' || e.shiftKey) step(undone, past); else step(past, undone); }
  if (k === 's') { e.preventDefault(); $('save').click(); }
});
file.addEventListener('change', async () => {
  const f = file.files?.[0];
  if (!f) return;
  const text = await f.text();
  file.value = '';
  let p: any;
  try { p = JSON.parse(text); } catch { fatal = [`${f.name} is not valid JSON.`]; return draw(); }
  if (!p || typeof p !== 'object' || !Array.isArray(p.parts) || p.schemaVersion !== 1) { fatal = [`${f.name} is not a GD&T stack-up project.`]; return draw(); }
  replace(p, 'results'); toast(`Opened ${f.name}`);
});
draw();
if (view === 'guide') document.getElementById(location.hash.slice(1))?.scrollIntoView();
