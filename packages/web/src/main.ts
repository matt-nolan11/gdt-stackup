import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import '@fontsource/ibm-plex-sans-condensed/latin-400.css';
import '@fontsource/ibm-plex-sans-condensed/latin-600.css';
import './style.css';
import { analyzeProject, ProjectError, type Project, type ProjectResult } from '@gdt-stackup/engine';
import { h } from './dom.ts';
import { resultView } from './view.ts';

const examples = Object.entries(import.meta.glob<Project>('../../../examples/*.json', { eager: true, import: 'default' })).sort(([a], [b]) => a.localeCompare(b)).map(([, p]) => p);
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const main = $('top'), pick = $<HTMLSelectElement>('example'), file = $<HTMLInputElement>('file'), status = $('status');
let current: ProjectResult | null = null;
const say = (t: string) => { status.textContent = t; };

function show(project: unknown): void {
  try {
    current = analyzeProject(project);
    main.replaceChildren(...resultView(current));
    say(`Showing ${current.name}`);
  } catch (e) {
    problem(e instanceof ProjectError ? e.issues.map((i) => `${i.path} ${i.message}`) : [(e as Error).message]);
  }
  setButtons();
}
function problem(list: string[]): void {
  current = null;
  main.replaceChildren(h('div', { class: 'intro' }, h('h1', {}, 'This project could not be read'), h('p', {}, `Fix ${list.length === 1 ? 'this' : `these ${list.length} items`} in the file, then open it again.`), h('ul', { class: 'problems' }, ...list.map((t) => h('li', {}, t)))));
  say('The project could not be read');
  setButtons();
}
function setButtons(): void {
  for (const id of ['excel', 'pdf']) $<HTMLButtonElement>(id).disabled = !current;
}

async function save(kind: 'xlsx' | 'pdf'): Promise<void> {
  if (!current) return;
  const button = $<HTMLButtonElement>(kind === 'pdf' ? 'pdf' : 'excel'), r = current;
  button.disabled = true;
  try {
    const data = kind === 'pdf' ? (await import('@gdt-stackup/report/pdf')).pdfReport(r) : (await import('@gdt-stackup/report/excel')).excelReport(r);
    const url = URL.createObjectURL(new Blob([data as Uint8Array<ArrayBuffer>], { type: kind === 'pdf' ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    const a = h('a', { href: url, download: `${r.name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim().slice(0, 80) || 'report'}.${kind}` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    say(`Exported ${kind === 'pdf' ? 'PDF' : 'Excel'}`);
  } catch (e) {
    main.prepend(h('p', { class: 'note', role: 'alert' }, `The report could not be created: ${(e as Error).message}`));
  } finally { button.disabled = !current; }
}

pick.append(h('option', { value: '', disabled: true, hidden: true }, 'Choose'), ...examples.map((p, i) => h('option', { value: i }, p.name)));
pick.addEventListener('change', () => show(examples[Number(pick.value)]));
$('open').addEventListener('click', () => file.click());
file.addEventListener('change', async () => {
  const f = file.files?.[0];
  if (!f) return;
  const text = await f.text();
  pick.value = ''; file.value = '';
  let data: unknown;
  try { data = JSON.parse(text); } catch { return problem([`${f.name} is not valid JSON.`]); }
  show(data);
});
$('excel').addEventListener('click', () => save('xlsx'));
$('pdf').addEventListener('click', () => save('pdf'));
pick.value = '4';
show(examples[4]);
