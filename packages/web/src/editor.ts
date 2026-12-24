import { analyzeFit, analyzePattern, analyzeStack, b41Classes, buildEdges, findFastener, findPaths, fromMm, listFasteners, resolveSize, sourcesForFastener, sourcesForSize, validId, ID_RULE, type BoltedMate, type FitMate, type Issue, type SizeSpec, type Units } from '@gdt-stackup/engine';
import { h } from './dom.ts';
import { sourceIcon } from './sources.ts';
import { helpLink } from './guide.ts';
import { chainNote, chainView, stackRanges } from './view.ts';
import { addCopy, assemblyNames, contactToGap, copiesOf, evaluate, explainPaths, items, parseNumber, reachable, removeCopy, removeDimension, removeFeature, removeMate, removePart, renameCopy, renameInPart, renameMate, renamePart, unique, type Draft, type Evaluation, type Obj, type Removed } from './state.ts';

export interface Host {
  draft: () => Draft;
  /** Records an undo step (consecutive edits to one field share a step), applies a change and saves. */
  edit: (field: string, change: () => void) => void;
  redraw: () => void;
  toast: (text: string) => void;
}
type Option = [value: string, label: string];
type Kids = (Node | string | null | false | undefined)[];

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const KINDS: Record<string, string> = { hole: 'Hole', pin: 'Pin', slot: 'Slot', tab: 'Tab', plane: 'Flat face' };
const MATES: Record<string, string> = { bolted: 'Bolted joint', fit: 'Fit', contact: 'Face contact' };
const ISO_COMMON = ['H7', 'H8', 'H9', 'H11', 'F8', 'G7', 'JS7', 'K7', 'M7', 'N7', 'P7', 'R7', 'S7', 'f7', 'g6', 'h6', 'h7', 'h9', 'js6', 'k6', 'm6', 'n6', 'p6', 'r6', 's6'];

export class Editor {
  /** "project", "part:<index>", "mate:<index>" or "stack:<index>". */
  selected = 'project';
  private host: Host;
  private open = new Set<string>();
  private live: ((e: Evaluation) => void)[] = [];
  private root = h('div', { class: 'editor' });
  constructor(host: Host) { this.host = host; }

  private get p() { return this.host.draft(); }
  private act(change: () => void, focus?: string): void {
    this.host.edit(`act${performance.now()}`, change);
    this.host.redraw();
    if (focus) this.focus(focus);
  }
  focus(path: string): void {
    const el = this.root.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`) ?? this.root.querySelector<HTMLElement>(`[data-item="${CSS.escape(path)}"]`);
    const target = el?.matches('input, select') ? el : el?.querySelector<HTMLElement>('input, select, summary') ?? el;
    target?.focus({ preventScroll: true });
    (el ?? this.root).scrollIntoView({ block: 'center' });
  }
  /** Opens whatever an issue path points at. */
  reveal(path: string): void {
    const m = /^project\.(parts|mates|stacks)\[(\d+)\]((?:\.\w+\[\d+\])?)/.exec(path);
    this.selected = m ? `${m[1]!.slice(0, -1)}:${m[2]}` : 'project';
    if (m?.[3]) this.open.add(m[0]);
    this.host.redraw();
    this.focus(this.root.querySelector(`[data-path="${CSS.escape(path)}"]`) ? path : m ? m[0] : 'project.name');
  }

  /* Fields */
  private wrap(label: string, control: HTMLElement, path: string, hint?: string, cls = ''): HTMLElement {
    const id = `f-${path.replace(/[^\w]+/g, '-')}`;
    control.id = id; control.dataset.path = path; control.setAttribute('aria-describedby', `${id}-m`);
    return h('div', { class: `field ${cls}` }, h('label', { for: id }, label), control, hint ? h('span', { class: 'hint' }, hint) : null, h('span', { class: 'message', id: `${id}-m` }));
  }
  private text(o: Obj, k: string, path: string, label: string, hint?: string): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', value: o[k] ?? '' }) as HTMLInputElement;
    el.addEventListener('input', () => this.host.edit(path, () => { if (el.value) o[k] = el.value; else delete o[k]; }));
    return this.wrap(label, el, path, hint);
  }
  /** `keep` stores an empty field as null, which sizes use to remember how they are being entered. */
  private number(o: Obj, k: string, path: string, label: string, opt: { hint?: string; keep?: boolean; after?: () => void } = {}): HTMLElement {
    const el = h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', class: 'number', value: o[k] ?? '' }) as HTMLInputElement;
    el.addEventListener('input', () => this.host.edit(path, () => {
      const v = parseNumber(el.value);
      if (v === null && !opt.keep) delete o[k]; else o[k] = v;
      opt.after?.();
    }));
    return this.wrap(label, el, path, opt.hint, 'short');
  }
  private select(value: string, options: Option[] | [string, Option[]][], path: string, label: string, change: (v: string) => void, hint?: string, cls = ''): HTMLElement {
    const opts = (list: Option[]) => list.map(([v, l]) => h('option', { value: v, selected: v === value }, l));
    const grouped = Array.isArray(options[0]?.[1]), flat = (grouped ? (options as [string, Option[]][]).flatMap(([, l]) => l) : options) as Option[];
    const el = h('select', {}, !flat.some(([v]) => v === value) && h('option', { value, selected: true, disabled: true }, value ? `${value} (missing)` : 'Choose'),
      ...(grouped ? (options as [string, Option[]][]).filter(([, l]) => l.length).map(([g, l]) => h('optgroup', { label: g }, ...opts(l))) : opts(options as Option[]))) as HTMLSelectElement;
    el.addEventListener('change', () => this.act(() => change(el.value)));
    return this.wrap(label, el, path, hint, cls);
  }
  private check(on: boolean, path: string, label: string, change: (v: boolean) => void, hint?: string): HTMLElement {
    const el = h('input', { type: 'checkbox', checked: on, 'data-path': path }) as HTMLInputElement;
    el.addEventListener('change', () => this.act(() => change(el.checked)));
    return h('div', { class: 'field tick' }, h('label', {}, el, ` ${label}`), hint ? h('span', { class: 'hint' }, hint) : null, h('span', { class: 'message' }));
  }
  /** Renames apply when the field is left, so half-typed names never collide with real ones. */
  private rename(current: string, path: string, taken: () => string[], apply: (to: string) => void, label = 'Name'): HTMLElement {
    const el = h('input', { type: 'text', autocomplete: 'off', value: current }) as HTMLInputElement, field = this.wrap(label, el, path);
    el.addEventListener('change', () => {
      const to = el.value.trim();
      if (to === current) return;
      const problem = !validId(to) ? cap(ID_RULE) : taken().includes(to) ? 'That name is already used' : '';
      if (problem) { field.querySelector('.message')!.textContent = `${problem}. Still named ${current}`; el.setAttribute('aria-invalid', 'true'); return; }
      this.act(() => apply(to));
    });
    return field;
  }
  private units(o: Obj, path: string, inherited: Units, from: string): HTMLElement {
    return this.select(o.units ?? '', [['', `${from}, ${inherited}`], ['mm', 'mm'], ['in', 'in']], `${path}.units`, 'Units', (v) => { if (v) o.units = v; else delete o.units; }, undefined, 'short');
  }
  private fasteners(custom: boolean, value: string, path: string, label: string, change: (v: string) => void): HTMLElement {
    const known = findFastener(value)?.designation, own = items(this.p, 'fasteners').map((f): Option => [f.id, f.name ?? f.id]);
    const set = (f: Parameters<typeof listFasteners>[0]): Option[] => listFasteners(f).filter((x) => custom || x.clearance).map((x) => [x.designation, x.designation]);
    return this.select(own.some(([v]) => v === value) ? value : known ?? value, [...(custom && own.length ? [['Custom', own] as [string, Option[]]] : []),
      ['Metric coarse', set({ system: 'metric', series: 'coarse' })], ['Metric fine', set({ system: 'metric', series: 'fine' })], ['Inch coarse, UNC', set({ system: 'inch', series: 'coarse' })], ['Inch fine, UNF', set({ system: 'inch', series: 'fine' })],
      ...(custom ? [['Metric dowels', set({ system: 'metric', kind: 'dowel' })], ['Inch dowels', set({ system: 'inch', kind: 'dowel' })]] as [string, Option[]][] : [])], path, label, change);
  }

  /** Size entry in any of the four forms, with the resulting limits shown underneath. */
  private size(o: Obj, path: string, units: () => Units, internal: boolean, clearance: boolean): HTMLElement {
    const at = `${path}.size`, s: Obj = (o.size ??= { min: null, max: null });
    const mode = 'clearanceFor' in s ? 'hole' : 'class' in s ? 'class' : 'nominal' in s ? 'plusminus' : 'limits';
    const change = (to: string) => {
      let lim: { min: number; max: number } | null = null;
      try { const r = resolveSize(s as SizeSpec, units(), internal), u = units(); lim = { min: fromMm(r.min, u), max: fromMm(r.max, u) }; } catch { /* incomplete */ }
      const nominal = typeof s.nominal === 'number' ? s.nominal : lim?.min ?? null, round = (v: number) => Number(v.toFixed(7));
      o.size = to === 'limits' ? { min: lim?.min ?? null, max: lim?.max ?? null } : to === 'class' ? { nominal, class: '' } : to === 'hole' ? { clearanceFor: '', fit: 'normal' }
        : { nominal, upper: lim && nominal !== null ? round(lim.max - nominal) : null, lower: lim && nominal !== null ? round(lim.min - nominal) : null };
    };
    const out = h('div', { class: 'readout', role: 'status' });
    this.live.push(() => {
      try {
        const r = resolveSize(s as SizeSpec, units(), internal), u = units(), d = u === 'mm' ? 4 : 5, ids = sourcesForSize(s as SizeSpec);
        if (Object.values(s).some((v) => v === null)) throw new Error();
        out.replaceChildren(h('span', {}, `${fromMm(r.min, u).toFixed(d)} to ${fromMm(r.max, u).toFixed(d)} ${u}`), sourceIcon(ids, 'this size') ?? '');
      } catch { out.replaceChildren(); }
    });
    const list = `classes-${at.replace(/\W+/g, '-')}`, cls = h('input', { type: 'text', list, autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', value: s.class ?? '' }) as HTMLInputElement;
    cls.addEventListener('input', () => this.host.edit(`${at}.class`, () => { s.class = cls.value.trim(); }));
    const n = (k: string, label: string, hint?: string) => this.number(s, k, `${at}.${k}`, label, { keep: true, ...(hint ? { hint } : {}) });
    return h('div', { class: 'group', 'data-path': at }, h('div', { class: 'row' },
      this.select(mode, [['limits', 'Min and max'], ['plusminus', 'Plus and minus'], ['class', 'Fit class'], ...(clearance ? [['hole', 'Standard clearance hole'] as Option] : [])], `${at}#mode`, 'Size entered as', change),
      ...(mode === 'limits' ? [n('min', 'Minimum'), n('max', 'Maximum')] : mode === 'plusminus' ? [n('nominal', 'Nominal'), n('upper', 'Upper', 'Signed, such as -0.007'), n('lower', 'Lower')]
        : mode === 'class' ? [n('nominal', 'Nominal'), this.wrap('Class', cls, `${at}.class`, 'H7, g6, RC4', 'short'), h('datalist', { id: list }, ...[...ISO_COMMON.filter((c) => (c === c.toLowerCase()) !== internal), ...b41Classes()].map((c) => h('option', { value: c })))]
          : [this.fasteners(false, s.clearanceFor, `${at}.clearanceFor`, 'For fastener', (v) => { s.clearanceFor = v; }), this.select(s.fit ?? 'normal', [['close', 'Close'], ['normal', 'Normal'], ['loose', 'Loose']], `${at}.fit`, 'Hole fit', (v) => { s.fit = v; }, undefined, 'short')])),
      out, h('span', { class: 'message' }));
  }
  private position(o: Obj, path: string, pattern: boolean, tapped = false): HTMLElement[] {
    const c: Obj = o.position ?? {}, tidy = () => { if (!pattern && c.tolerance === undefined && c.modifier === undefined) delete o.position; else o.position = c; };
    return [this.number(c, 'tolerance', `${path}.position.tolerance`, 'Position tolerance', { hint: pattern ? 'Diameter of the zone' : 'Diameter of the zone. Leave empty if none', after: tidy }),
      ...(pattern || o.position ? [!tapped && this.select(c.modifier ?? 'RFS', [['RFS', 'Regardless of size'], ['MMC', 'At MMC'], ['LMC', 'At LMC']], `${path}.position.modifier`, 'Applies', (v) => { if (v === 'RFS') delete c.modifier; else c.modifier = v; tidy(); }),
        pattern && this.number(c, 'lower', `${path}.position.lower`, 'Lower segment', { hint: 'Composite callouts only', after: tidy })].filter((x): x is HTMLElement => !!x) : [])];
  }

  /* Cards */
  private remove(label: string, run: () => Removed | void): HTMLElement {
    return h('button', { type: 'button', class: 'plain', onclick: () => {
      let r: Removed | void;
      this.act(() => { r = run(); });
      const also = r! ? ([['dimensions', 'dimension'], ['mates', 'mate'], ['stacks', 'stack']] as const).filter(([k]) => r![k]).map(([k, n]) => `${r![k]} ${n}${r![k] > 1 ? 's' : ''}`) : [];
      this.host.toast(`Deleted ${label}${also.length ? `, with ${also.join(' and ')} that used it` : ''}`);
    } }, 'Delete');
  }
  private card(path: string, name: string, about: () => string, ...body: Kids): HTMLElement {
    const note = h('span', { class: 'about' }), d = h('details', { class: 'card', 'data-item': path, open: this.open.has(path) }, h('summary', {}, h('b', {}, name || 'Unnamed'), note, h('span', { class: 'flag' })), h('div', { class: 'card-body' }, ...body, h('span', { class: 'message' }))) as HTMLDetailsElement;
    this.live.push(() => { note.textContent = about(); });
    d.addEventListener('toggle', () => { if (d.open) this.open.add(path); else this.open.delete(path); });
    return d;
  }
  private list(title: string, help: Parameters<typeof helpLink>[0], empty: string, cards: HTMLElement[], ...add: HTMLElement[]): HTMLElement {
    return h('section', { class: 'list' }, h('h3', {}, title, ' ', helpLink(help, title.toLowerCase())), ...(cards.length ? cards : [h('p', { class: 'quiet' }, empty)]), h('div', { class: 'actions' }, ...add));
  }
  private button(label: string, run: () => void): HTMLElement { return h('button', { type: 'button', onclick: run }, label); }
  private sizeText(o: Obj): string {
    const s = o.size as Obj | undefined;
    if (!s) return '';
    if ('clearanceFor' in s) return s.clearanceFor ? `${s.clearanceFor}, ${s.fit ?? 'normal'} clearance` : '';
    if ('class' in s) return s.nominal !== null && s.class ? `${s.nominal} ${s.class}` : '';
    if ('nominal' in s) return s.nominal === null ? '' : `${s.nominal}, ${s.upper ?? '?'} / ${s.lower ?? '?'}`;
    return s.min === null || s.max === null ? '' : `${s.min} to ${s.max}`;
  }

  /* Part */
  private part(i: number): Kids {
    const p = this.p, part = p.parts[i] as Obj, path = `project.parts[${i}]`, base = (): Units => part.units ?? p.units;
    const inside = () => [...items(part, 'features'), ...items(part, 'patterns')].map((f) => f.id), copies = items(p, 'instances').filter((c) => c.part === part.id);
    const others = (id: string) => inside().filter((x) => x !== id);
    const add = (key: string, item: Obj) => { const at = `${path}.${key}[${items(part, key).length}]`; this.open.add(at); this.act(() => { (part[key] ??= []).push(item); }, at); };
    const newFeature = (kind: string) => add('features', { id: unique(KINDS[kind]!, inside()), kind, ...(kind === 'plane' ? {} : { size: { min: null, max: null } }) });
    const del = (item: Obj) => this.remove(item.id, () => { this.closeAll(path); return removeFeature(p, part, item); });

    const features = items(part, 'features').map((f, n) => {
      const at = `${path}.features[${n}]`, u = (): Units => f.units ?? base(), internal = f.kind === 'hole' || f.kind === 'slot', datum = items(part, 'datums').find((d) => d.feature === f.id);
      const letter = h('input', { type: 'text', maxlength: '2', autocomplete: 'off', value: datum?.label ?? '' }) as HTMLInputElement;
      letter.addEventListener('input', () => this.host.edit(`${at}#datum`, () => {
        part.datums = items(part, 'datums').filter((d) => d.feature !== f.id);
        if (letter.value.trim()) part.datums.push({ label: letter.value.trim().toUpperCase(), feature: f.id });
      }));
      return this.card(at, f.id, () => [KINDS[f.kind], this.sizeText(f), items(part, 'datums').filter((d) => d.feature === f.id).map((d) => `datum ${d.label}`)[0]].filter(Boolean).join(', '),
        h('div', { class: 'row' }, this.rename(f.id, `${at}.id`, () => others(f.id), (to) => renameInPart(p, part, f, to, 'feature')),
          this.select(f.kind, Object.entries(KINDS), `${at}.kind`, 'Kind', (v) => { f.kind = v; if (v === 'plane') { delete f.size; delete f.position; delete f.units; } else f.size ??= { min: null, max: null }; }, undefined, 'short'),
          f.kind !== 'plane' && this.units(f, at, base(), 'Part'), this.wrap('Datum letter', letter, `${at}#datum`, undefined, 'short')),
        f.kind !== 'plane' && this.size(f, at, u, internal, f.kind === 'hole'),
        f.kind !== 'plane' && h('div', { class: 'row' }, ...this.position(f, at, false)), del(f));
    });

    const PAT: Record<string, string> = { clearance: 'Clearance holes', tapped: 'Tapped holes', pressed: 'Pressed dowels' };
    const newPattern = (kind: string) => add('patterns', { id: unique(kind === 'clearance' ? 'Bolt holes' : kind === 'tapped' ? 'Tapped holes' : 'Dowels', inside()), kind, count: 4, position: {}, ...(kind === 'clearance' ? { size: { clearanceFor: '', fit: 'normal' } } : { projected: true }) });
    const patterns = items(part, 'patterns').map((t, n) => {
      const at = `${path}.patterns[${n}]`, clear = t.kind === 'clearance', zone = t.projected === true ? 'full' : typeof t.projected === 'number' || t.projected === null ? 'height' : 'none';
      return this.card(at, t.id, () => [`${t.count ?? '?'} ${(PAT[t.kind] ?? '').toLowerCase()}`, this.sizeText(t), t.position?.tolerance !== undefined && `position ${t.position.tolerance}`].filter(Boolean).join(', '),
        h('div', { class: 'row' }, this.rename(t.id, `${at}.id`, () => others(t.id), (to) => renameInPart(p, part, t, to, 'feature')),
          this.select(t.kind, Object.entries(PAT), `${at}.kind`, 'Kind', (v) => {
            t.kind = v;
            if (v === 'clearance') { t.size ??= { clearanceFor: '', fit: 'normal' }; delete t.projected; delete t.engagement; } else { delete t.size; delete t.thickness; delete t.position?.modifier; t.projected ??= true; }
          }), this.number(t, 'count', `${at}.count`, 'Number of holes', { after: () => { if (t.layout && t.layout.length !== t.count) delete t.layout; } }), this.units(t, at, base(), 'Part')),
        clear && this.size(t, at, () => t.units ?? base(), true, true),
        h('div', { class: 'row' }, ...this.position(t, at, true, !clear)),
        clear ? h('div', { class: 'row' }, this.number(t, 'thickness', `${at}.thickness`, 'Maximum thickness', { hint: 'Needed when the mating holes have no projected zone' }))
          : h('div', { class: 'row' }, this.select(zone, [['full', 'Yes, through the mating part'], ['none', 'No'], ['height', 'Yes, to a set height']], `${at}#zone`, 'Projected tolerance zone', (v) => { if (v === 'full') t.projected = true; else if (v === 'none') delete t.projected; else t.projected = null; }),
            zone === 'height' && this.number(t, 'projected', `${at}.projected`, 'Zone height', { keep: true }), zone !== 'full' && this.number(t, 'engagement', `${at}.engagement`, 'Minimum engagement', { hint: 'Thread or pin depth' })), del(t));
    });

    const names = (round = false): Option[] => (round ? items(part, 'features').filter((f) => f.kind === 'hole' || f.kind === 'pin') : [...items(part, 'features'), ...items(part, 'patterns')]).map((f) => [f.id, f.id]);
    const find = (id: string) => items(part, 'features').find((f) => f.id === id);
    const dimensions = items(part, 'dimensions').map((d, n) => {
      const at = `${path}.dimensions[${n}]`, linear = d.type === 'linear', mode = d.profile !== undefined ? 'profile' : d.positionOf ? 'position' : d.basic ? 'basic' : 'plusminus';
      const u = this.units(d, at, base(), 'Part'), where = [['from', 'From'], ['to', linear ? 'To' : 'Controlled feature']].map(([k, l]) => this.select(d[k!] ?? '', names(!linear), `${at}.${k}`, l!, (v) => { d[k!] = v; }));
      const placed = [d.to, d.from].filter((x) => find(x)?.position), shift = d.datumShift as Obj | undefined;
      const title = d.name !== undefined ? this.text(d, 'name', `${at}.name`, 'Name') : this.rename(d.id, `${at}.id`, () => items(part, 'dimensions').filter((x) => x !== d).map((x) => x.id), (to) => renameInPart(p, part, d, to, 'dimension'));
      return this.card(at, d.name ?? d.id, () => `${d.from || '?'} to ${d.to || '?'}${linear ? `, ${d.nominal ?? '?'}` : `, ${d.control} ${d.tolerance ?? find(d.to)?.position?.tolerance ?? '?'}`}`,
        h('div', { class: 'row' }, title, ...where, u),
        linear ? h('div', { class: 'row' }, this.number(d, 'nominal', `${at}.nominal`, 'Distance', { hint: 'Negative if it runs the other way' }),
          this.select(mode, [['plusminus', 'Upper and lower'], ['profile', 'Profile'], ['position', 'Position of a feature'], ['basic', 'Basic only']], `${at}#tolerance`, 'Toleranced by', (v) => {
            for (const k of ['upper', 'lower', 'profile', 'positionOf', 'basic']) delete d[k];
            if (v !== 'plusminus') d.basic = true;
            if (v === 'profile') d.profile = null;
            if (v === 'position') d.positionOf = find(d.from)?.position && !find(d.to)?.position ? 'from' : 'to';
          }, mode === 'basic' ? 'For bolt patterns: the bolted joint adds their position tolerance' : undefined),
          ...(mode === 'plusminus' ? [this.number(d, 'upper', `${at}.upper`, 'Upper'), this.number(d, 'lower', `${at}.lower`, 'Lower', { hint: 'Signed, such as -0.05' })] : mode === 'profile' ? [this.number(d, 'profile', `${at}.profile`, 'Profile zone', { hint: 'Total width', keep: true })]
            : mode === 'position' ? [this.select(d.positionOf, [['to', d.to || 'To'], ['from', d.from || 'From']], `${at}.positionOf`, 'Feature with the position callout', (v) => { d.positionOf = v; }, placed.length ? undefined : 'Give that feature a position tolerance first')] : []))
          : h('div', { class: 'row' }, this.select(d.control, [['position', 'Position'], ['runout', 'Runout'], ['play', 'Internal play']], `${at}.control`, 'Controlled by', (v) => { d.control = v; if (v !== 'position') delete d.modifier; }),
            this.number(d, 'tolerance', `${at}.tolerance`, d.control === 'runout' ? 'Runout, total reading' : d.control === 'play' ? 'Play, diametral' : 'Position zone', d.control === 'position' ? { hint: "Leave empty to use the feature's own callout" } : {}),
            d.control === 'position' && d.tolerance !== undefined && this.select(d.modifier ?? 'RFS', [['RFS', 'Regardless of size'], ['MMC', 'At MMC'], ['LMC', 'At LMC']], `${at}.modifier`, 'Applies', (v) => { if (v === 'RFS') delete d.modifier; else d.modifier = v; })),
        h('div', { class: 'row' }, this.check(!!shift, `${at}#shift`, 'Allow datum shift', (v) => { if (v) d.datumShift = { feature: '', boundary: null }; else delete d.datumShift; }),
          shift && this.select(shift.feature, items(part, 'features').filter((f) => f.size).map((f): Option => [f.id, f.id]), `${at}.datumShift.feature`, 'Datum feature', (v) => { shift.feature = v; }), shift && this.number(shift, 'boundary', `${at}.datumShift.boundary`, 'Boundary size', { hint: 'Such as its MMC size', keep: true })),
        this.remove(d.name ?? d.id, () => { this.closeAll(path); return removeDimension(p, part, d); }));
    });
    const dimId = () => items(part, 'dimensions').map((d) => d.id);

    return [h('div', { class: 'head', 'data-item': path }, h('h2', {}, part.id), this.remove(part.id, () => { this.open.clear(); this.selected = 'project'; return removePart(p, part); })),
      h('div', { class: 'row' }, this.rename(part.id, `${path}.id`, () => [...p.parts.map((x: Obj) => x.id), ...assemblyNames(p)].filter((x) => x !== part.id), (to) => renamePart(p, part, to)), this.text(part, 'number', `${path}.number`, 'Part number'), this.text(part, 'revision', `${path}.revision`, 'Revision'), this.units(part, path, p.units, 'Project')),
      h('p', { class: 'quiet' }, 'Changing units keeps the numbers as typed.'),
      this.list('Features', 'parts', 'Add the holes, pins, slots, tabs and faces that mate or carry a dimension.', features, ...Object.keys(KINDS).map((k) => this.button(`Add ${KINDS[k]!.toLowerCase()}`, () => newFeature(k)))),
      this.list('Bolt patterns', 'patterns', 'Add groups of holes that share one position callout.', patterns, ...Object.keys(PAT).map((k) => this.button(`Add ${PAT[k]!.toLowerCase()}`, () => newPattern(k)))),
      this.list('Dimensions', 'dimensions', 'Dimensions between features are what stacks are traced through.', dimensions, this.button('Add distance', () => add('dimensions', { id: unique('Distance', dimId()), type: 'linear', from: '', to: '' })), this.button('Add runout, position or play', () => add('dimensions', { id: unique('Coaxial control', dimId()), type: 'coaxial', from: '', to: '', control: 'runout' }))),
      h('section', { class: 'list' }, h('h3', {}, 'Copies in the assembly'), h('p', { class: 'quiet' }, copies.length ? 'Each copy varies on its own.' : 'Used once. Add a copy if the assembly has more than one, such as a pair of bearings.'),
        ...copies.map((c) => { const n = p.instances.indexOf(c); return h('div', { class: 'row', 'data-item': `project.instances[${n}]` }, this.rename(c.id, `project.instances[${n}].id`, () => assemblyNames(p).filter((x) => x !== c.id), (to) => renameCopy(p, c.id, to), 'Copy name'), copies.length > 1 && this.remove(c.id, () => removeCopy(p, c.id))); }),
        h('div', { class: 'actions' }, this.button('Add a copy', () => this.act(() => { addCopy(p, part); }))))];
  }
  private closeAll(path: string): void { for (const o of [...this.open]) if (o.startsWith(`${path}.`)) this.open.delete(o); }

  /* Mates */
  private refs(key: 'features' | 'patterns', kinds: string[] | null): [string, Option[]][] {
    return items(this.p, 'parts').flatMap((x) => copiesOf(this.p, x.id).map((n): [string, Option[]] => [n, items(x, key).filter((f) => !kinds || kinds.includes(f.kind)).map((f) => [`${n}.${f.id}`, `${n}: ${f.id}`])]));
  }
  private kindOf(ref: string): string | undefined {
    for (const x of items(this.p, 'parts')) for (const n of copiesOf(this.p, x.id)) for (const f of items(x, 'features')) if (`${n}.${f.id}` === ref) return f.kind;
    return undefined;
  }
  private float(m: Obj, path: string): HTMLElement {
    return this.select(typeof m.float === 'object' ? String(m.float.biased) : m.float ?? 'free', [['free', 'Free to float'], ['centered', 'Centered'], ['1', 'Pushed toward plus'], ['-1', 'Pushed toward minus']], `${path}.float`, 'In stacks, the clearance is',
      (v) => { if (v === 'free') delete m.float; else m.float = v === 'centered' ? v : { biased: Number(v) }; }, typeof m.float === 'object' ? 'Moves the second part relative to the first' : undefined);
  }
  private mate(i: number): Kids {
    const p = this.p, m = p.mates[i] as Obj, path = `project.mates[${i}]`, out = h('div', { class: 'outcome', role: 'status' }), body: Kids = [];
    const pick = (k: string, label: string, kinds: string[]) => this.select(m[k] ?? '', this.refs('features', kinds), `${path}.${k}`, label, (v) => { m[k] = v; });
    const num = (v: number) => v.toFixed(p.units === 'mm' ? 4 : 5);
    if (m.type === 'contact') body.push(h('div', { class: 'row' }, pick('a', 'Face', ['plane']), pick('b', 'Touches', ['plane'])), h('p', { class: 'quiet' }, 'Faces in contact carry a stack from one part to the next.'));
    if (m.type === 'fit') {
      const pair: Record<string, string> = { hole: 'pin', pin: 'hole', slot: 'tab', tab: 'slot' }, a = this.kindOf(m.a), b = this.kindOf(m.b), lim: Obj = m.limits ?? {}, tidy = () => { if (lim.min === undefined && lim.max === undefined) delete m.limits; else m.limits = lim; };
      const all = Object.keys(pair);
      body.push(h('div', { class: 'row' }, pick('a', 'Feature', all), pick('b', 'Fits', a ? [pair[a]!, ...(b && b !== pair[a] ? [b] : [])] : all)),
        h('div', { class: 'row' }, this.number(lim, 'min', `${path}.limits.min`, 'Least clearance allowed', { hint: 'Negative for interference', after: tidy }), this.number(lim, 'max', `${path}.limits.max`, 'Most clearance allowed', { after: tidy }), this.float(m, path)));
      this.live.push((e) => {
        const x = e.model?.project.mates?.find((q) => q.id === m.id && q.type === 'fit') as FitMate | undefined;
        if (!x) return out.replaceChildren();
        const r = analyzeFit(e.model!, x);
        out.replaceChildren(h('span', {}, h('b', {}, `${num(r.minClearance)} to ${num(r.maxClearance)}`), ` clearance, ${r.type === 'interference' ? 'an interference fit' : `a ${r.type} fit`}`), r.pass === undefined ? '' : h('strong', { class: r.pass ? 'pass' : 'fail' }, r.pass ? 'Pass' : 'Fail'));
      });
    }
    if (m.type === 'bolted') {
      const list: string[] = (m.patterns ??= ['', '']), held = list.some((r) => items(p, 'parts').some((x) => copiesOf(p, x.id).some((n) => items(x, 'patterns').some((t) => t.kind !== 'clearance' && `${n}.${t.id}` === r)))), fast = h('span', { class: 'beside' });
      this.live.push(() => fast.replaceChildren(sourceIcon(items(p, 'fasteners').some((f) => f.id === m.fastener) ? [] : sourcesForFastener(m.fastener ?? ''), 'this fastener') ?? ''));
      body.push(h('div', { class: 'row' }, this.fasteners(true, m.fastener ?? '', `${path}.fastener`, 'Fastener', (v) => { m.fastener = v; }), fast),
        h('div', { class: 'row', 'data-path': `${path}.patterns` }, ...list.map((r, n) => this.select(r, this.refs('patterns', null), `${path}.patterns[${n}]`, n ? `Joined to` : 'Bolt pattern', (v) => { list[n] = v; })), h('span', { class: 'message' })),
        h('div', { class: 'actions' }, this.button('Add another part', () => this.act(() => { list.push(''); })), list.length > 2 && this.button('Remove the last part', () => this.act(() => { list.pop(); }))),
        list.length > 2 && held ? h('p', { class: 'quiet' }, 'List the clearance parts in order, starting next to the tapped or pressed part.') : null,
        h('div', { class: 'row' }, this.select(m.locatedBy ?? 'datums', [['datums', 'Other datum features'], ['pattern', 'The bolts themselves']], `${path}.locatedBy`, 'Parts are located by', (v) => { if (v === 'datums') delete m.locatedBy; else m.locatedBy = v; }, 'Matters for composite position'), this.float(m, path)),
        !held && this.check(m.checkEachPart === true, `${path}.checkEachPart`, 'Check each part alone', (v) => { if (v) m.checkEachPart = true; else delete m.checkEachPart; }, "Stricter, as in Y14.5 Appendix B. Off, parts may share each other's clearance."));
      this.live.push((e) => {
        const x = e.model?.project.mates?.find((q) => q.id === m.id && q.type === 'bolted') as BoltedMate | undefined;
        if (!x) return out.replaceChildren();
        const r = analyzePattern(e.model!, x), least = Math.min(...r.pairs.map((q) => q.margin));
        out.replaceChildren(h('span', {}, h('b', {}, num(least)), ` margin, ${r.case} joint`), sourceIcon(['fastenerFormulas'], 'the fastener formulas')!, h('strong', { class: r.pass ? (r.sharesClearance ? 'shared' : 'pass') : 'fail' }, r.pass ? (r.sharesClearance ? 'Passes by sharing clearance' : 'Pass') : 'Fail'), ...r.warnings.map((w) => h('p', { class: 'quiet' }, `${w}.`)));
      });
    }
    const label = m.name ?? m.id, name = m.name !== undefined ? this.text(m, 'name', `${path}.name`, 'Name') : this.rename(m.id, `${path}.id`, () => p.mates.filter((x: Obj) => x !== m).map((x: Obj) => x.id), (to) => renameMate(p, m, to));
    return [h('div', { class: 'head', 'data-item': path }, h('h2', {}, label), this.remove(label, () => { this.selected = 'project'; return removeMate(p, m); })), h('p', { class: 'quiet' }, MATES[m.type] ?? m.type, ' ', helpLink(m.type === 'bolted' ? 'bolts' : m.type === 'fit' ? 'fits' : 'contacts', MATES[m.type]!.toLowerCase())), h('div', { class: 'row' }, name), ...body, h('span', { class: 'message' }), out];
  }

  /* Stacks */
  private nodeKind(ref: string): string | undefined {
    return this.kindOf(ref) ?? (this.refs('patterns', null).some(([, l]) => l.some(([v]) => v === ref)) ? 'pattern' : undefined);
  }
  private stack(i: number): Kids {
    const p = this.p, s = p.stacks[i] as Obj, path = `project.stacks[${i}]`, radial = s.direction === 'radial', out = h('div', { class: 'live', role: 'status' });
    s.start ??= { ref: '' }; s.end ??= { ref: '' };
    const now = evaluate(p), { model } = now, edges = model ? buildEdges(model) : [], near = s.start.ref ? reachable(edges, s.direction, s.start.ref) : null;
    const every = [...this.refs('features', radial ? ['hole', 'pin'] : null), ...this.refs('patterns', null)];
    const joined = every.map(([g, l]): [string, Option[]] => [g, l.filter(([v]) => near?.has(v))]), apart = every.flatMap(([, l]) => l.filter(([v]) => !near?.has(v)));
    const sized = (ref: string) => { const k = this.nodeKind(ref); return !!k && k !== 'plane' && k !== 'pattern'; };
    /** A new end invalidates a chosen path, and starts at the side that is usually wanted. */
    const setEnd = (k: 'start' | 'end', ref: string, direction = s.direction) => { s[k] = { ref, ...(sized(ref) ? { side: direction === 'radial' ? '+' : 'center' } : {}) }; delete s.path; delete s.distributions; };
    const end = (k: 'start' | 'end', label: string, options: [string, Option[]][]) => h('div', { class: 'row' }, this.select(s[k].ref, options, `${path}.${k}.ref`, label, (v) => setEnd(k, v)),
      sized(s[k].ref) && this.select(!s[k].side ? 'center' : radial && s[k].side === '-' ? '+' : s[k].side, radial ? [['+', 'Its surface'], ['center', 'Its axis']] : [['center', 'Center'], ['+', 'Plus side'], ['-', 'Minus side']], `${path}.${k}.side`, 'Measured at', (v) => { s[k].side = v; }));

    const found = s.start.ref && s.end.ref ? findPaths(edges, s.direction, s.start.ref, s.end.ref, 8) : [];
    type Path = (typeof found)[number];
    const words = (q: Path) => q.map((x) => x.edge.label ?? x.edge.id).join(', ') || 'Within one feature', same = (q: Path) => s.path?.length === q.length && q.every((x, n) => x.edge.id === s.path[n]);
    const choice = (on: boolean, title: string, detail: string, value?: string[]) => {
      const el = h('input', { type: 'radio', name: `path-${i}`, checked: on, 'data-path': `${path}#path${value?.join('|') ?? ''}` }) as HTMLInputElement;
      el.addEventListener('change', () => this.act(() => { if (value) s.path = value; else delete s.path; delete s.distributions; }));
      return h('label', {}, el, title, h('small', {}, detail));
    };
    const lim: Obj = s.limits ?? {}, tidy = () => { if (lim.min === undefined && lim.max === undefined) delete s.limits; else s.limits = lim; };
    const num = (v: number) => (v === 0 ? 0 : v).toFixed(p.units === 'mm' ? 4 : 5);
    const analyze = (e: Evaluation) => { const x = e.model?.project.stacks?.find((q) => q.id === s.id); return x ? analyzeStack(e.model!, x, { samples: 1 }) : null; };
    this.live.push((e) => {
      try {
        const r = analyze(e), pass = r?.worstCase.pass;
        if (!r) return out.replaceChildren();
        out.replaceChildren(h('p', {}, h('b', {}, `Mean ${num(r.mean)}. `), pass === undefined ? 'Set a limit to judge it.' : h('strong', { class: pass ? 'pass' : 'fail' }, pass ? 'Passes at worst case' : 'Fails at worst case')),
          r.mean < 0 ? h('p', { class: 'note' }, 'The mean is negative. If you are measuring a gap, swap the ends.') : '',
          stackRanges(r, num, false), chainView(r, num), h('p', { class: 'quiet' }, `${chainNote(r)} Monte Carlo and ranked contributors are in Results.`));
      } catch (x) { out.replaceChildren(found.length || s.path ? h('p', { class: 'fail' }, `${cap((x as Error).message.replace(/^Stack ".*?": /, ''))}.`) : ''); }
    });
    let contributors: ReturnType<typeof analyzeStack>['contributors'] = [];
    try { contributors = analyze(evaluate(p))?.contributors ?? []; } catch { /* reported above */ }

    const label = s.name ?? s.id, spread = `${path}#spread`;
    const more = h('details', { class: 'advanced', open: this.open.has(spread) }, h('summary', {}, 'Monte Carlo distributions'), h('p', { class: 'quiet' }, 'Normal puts ±3σ at the limits. Uniform makes every value equally likely, which suits free float.'),
      h('div', { class: 'row' }, ...contributors.filter((c) => c.plusMinus > 0).map((c) => this.select(c.distribution, [['normal', 'Normal'], ['uniform', 'Uniform']], `${path}.distributions.${c.id}`, c.label, (v) => { (s.distributions ??= {})[c.id] = v; })))) as HTMLDetailsElement;
    more.querySelector('summary')!.addEventListener('click', () => { if (more.open) this.open.delete(spread); else this.open.add(spread); });
    return [h('div', { class: 'head', 'data-item': path }, h('h2', {}, label), this.remove(label, () => { this.selected = 'project'; p.stacks = p.stacks.filter((x: Obj) => x !== s); })),
      h('div', { class: 'row' }, s.name !== undefined ? this.text(s, 'name', `${path}.name`, 'Name') : this.rename(s.id, `${path}.id`, () => p.stacks.filter((x: Obj) => x !== s).map((x: Obj) => x.id), (to) => { s.id = to; }),
        this.select(s.direction, [['linear', 'Along a line'], ['radial', 'Radial']], `${path}.direction`, 'Direction', (v) => {
          s.direction = v;
          for (const k of ['start', 'end'] as const) setEnd(k, v === 'radial' && !['hole', 'pin', 'pattern'].includes(this.nodeKind(s[k].ref) ?? '') ? '' : s[k].ref, v);
        })),
      end('start', 'Start at', every), end('end', 'End at', near ? [...joined, ['Not connected to the start', apart]] : every),
      h('p', { class: 'quiet' }, radial ? 'The result is the end radius minus the start radius. For a gap, start at the inner part.' : 'The result is the distance from start to end, positive in the plus direction.', ' ', helpLink('stacks', 'stacks')),
      h('div', { class: 'actions' }, this.button('Swap ends', () => this.act(() => { [s.start, s.end] = [s.end, s.start]; if (s.path) s.path = [...s.path].reverse(); }))),
      s.start.ref && s.end.ref && !found.length ? h('div', { class: 'note' }, h('p', {}, `Nothing connects these two in a ${s.direction} stack yet. ${near && near.size > 1 ? `From the start you can reach ${[...near].filter((x) => x !== s.start.ref).slice(0, 8).map((x) => x.replace('.', ': ')).join(', ')}.` : 'No dimension or mate leads away from the start in this direction.'}`),
        h('p', {}, radial ? 'Add a fit, a bolted joint, or a runout, position or play control to bridge the gap.' : 'Add a distance or a mate to bridge the gap.')) : null,
      this.reasons(found, now),
      found.length > 1 || s.path ? h('fieldset', { class: 'paths' }, h('legend', {}, `${found.length === 8 ? 'The 8 shortest paths are listed' : `${found.length} path${found.length === 1 ? '' : 's'} found`}. Choose the one that sets this distance in the real assembly.`),
        choice(!s.path, 'Shortest path, updated if the model changes', found[0] ? words(found[0]) : ''), ...found.map((q) => choice(same(q), `Always this one, ${q.length} step${q.length === 1 ? '' : 's'}`, words(q), q.map((x) => x.edge.id))),
        s.path && !found.some(same) ? choice(true, 'Path set in the project file', s.path.join(', '), s.path) : null) : null,
      h('span', { class: 'message' }),
      h('div', { class: 'row' }, this.number(lim, 'min', `${path}.limits.min`, 'Smallest allowed', { after: tidy }), this.number(lim, 'max', `${path}.limits.max`, 'Largest allowed', { after: tidy }), this.number(s, 'rssFactor', `${path}.rssFactor`, 'RSS safety factor', { hint: '1.5 if empty' })),
      out, contributors.length ? more : null];
  }
  /** Says what in the model gives a stack several paths, and offers the usual fix. */
  private reasons(found: Parameters<typeof explainPaths>[1], e: Evaluation): HTMLElement | null {
    if (found.length < 2 || !e.model) return null;
    const names = (n: string[]) => (n.length > 1 ? `${n.slice(0, -1).join(', ')} and ${n.at(-1)}` : n[0]!);
    return h('div', { class: 'note why' }, h('p', {}, h('b', {}, 'Why there is more than one path')), ...explainPaths(e.model, found).map((r) => {
      if (r.kind === 'dimensions') return h('p', {}, `${r.part} has more dimensions than it needs between the same features: ${names(r.names)}. Keep the ones on the drawing and delete the rest, or choose the path the drawing tolerances.`);
      if (r.kind === 'mates') return h('p', {}, `${names(r.names)} join the same parts. Usually a face contact or a tight fit sets the position and looser joints follow, so choose the path through the one that sets it.`);
      return h('div', {}, h('p', {}, `${names(r.names)} form a loop, so tolerances will not let them all touch at once. If one of them should have a gap, turn it into a check:`),
        h('div', { class: 'actions' }, ...r.ids.map((id, n) => this.button(`Check the gap at ${r.names[n]}`, () => {
          let at = 0;
          this.act(() => { at = contactToGap(this.p, id); this.selected = `stack:${at}`; });
          this.host.toast(`Replaced the contact ${r.names[n]} with a gap check`);
        }))), h('p', { class: 'quiet' }, 'This removes that contact and adds a stack that must stay above zero. It assumes the faces are meant to be apart, so swap the ends if they would overlap instead.'));
    }));
  }
  private addStack(): void {
    const p = this.p, n = items(p, 'stacks').length;
    this.selected = `stack:${n}`;
    this.act(() => { (p.stacks ??= []).push({ id: unique('Stack', items(p, 'stacks').map((x) => x.id)), direction: 'linear', start: { ref: '' }, end: { ref: '' } }); }, `project.stacks[${n}].id`);
  }

  private project(): Kids {
    const p = this.p;
    return [h('div', { class: 'head' }, h('h2', {}, 'Project'), helpLink('start', 'getting started')), h('div', { class: 'row' }, this.text(p, 'name', 'project.name', 'Name'), this.select(p.units, [['mm', 'Millimeters'], ['in', 'Inches']], 'project.units', 'Units', (v) => { p.units = v; }, 'For results, and for parts that do not set their own')),
      h('p', { class: 'quiet' }, 'Changing units keeps the numbers as typed.'),
      items(p, 'parts').length ? h('p', {}, 'Choose a part, mate or stack to edit it.') : h('div', { class: 'start' }, h('p', {}, 'Start with the parts, then add the mates that join them and the stacks to check.'), h('button', { type: 'button', class: 'main', onclick: () => this.addPart() }, 'Add the first part'))];
  }
  private addPart(): void { const p = this.p, n = items(p, 'parts').length; this.selected = `part:${n}`; this.act(() => { (p.parts ??= []).push({ id: unique('Part', assemblyNames(p).concat(items(p, 'parts').map((x) => x.id))), features: [] }); }, `project.parts[${n}].id`); }
  private addMate(type: string): void {
    const p = this.p, n = items(p, 'mates').length;
    this.selected = `mate:${n}`;
    this.act(() => { (p.mates ??= []).push({ id: unique(MATES[type]!, items(p, 'mates').map((m) => m.id)), type, ...(type === 'bolted' ? { fastener: '', patterns: ['', ''] } : { a: '', b: '' }) }); }, `project.mates[${n}].id`);
  }

  view(): HTMLElement {
    const p = this.p, [kind, at] = this.selected.split(':'), n = Number(at);
    if ((kind === 'part' && !p.parts?.[n]) || (kind === 'mate' && !p.mates?.[n]) || (kind === 'stack' && !p.stacks?.[n])) this.selected = 'project';
    const now = this.selected;
    this.live = [];
    const go = (key: string, label: string, path: string) => h('button', { type: 'button', 'data-nav': path, 'aria-current': key === now ? 'true' : undefined, onclick: () => { this.selected = key; this.host.redraw(); this.root.querySelector<HTMLElement>('.pane')?.scrollIntoView({ block: 'nearest' }); } }, h('span', {}, label), h('span', { class: 'flag' }));
    const nav = h('nav', { class: 'tree', 'aria-label': 'Parts, mates and stacks' }, go('project', 'Project', 'project.name'),
      h('h3', {}, 'Parts'), ...items(p, 'parts').map((x, i) => go(`part:${i}`, x.id || 'Unnamed', `project.parts[${i}]`)), this.button('Add part', () => this.addPart()),
      h('h3', {}, 'Mates'), ...items(p, 'mates').map((x, i) => go(`mate:${i}`, x.name ?? x.id, `project.mates[${i}]`)), ...Object.keys(MATES).map((t) => this.button(`Add ${MATES[t]!.toLowerCase()}`, () => this.addMate(t))),
      h('h3', {}, 'Stacks'), ...items(p, 'stacks').map((x, i) => go(`stack:${i}`, x.name ?? x.id, `project.stacks[${i}]`)), this.button('Add stack', () => this.addStack()));
    const pane = h('div', { class: 'pane' }, ...(now === 'project' ? this.project() : now.startsWith('part') ? this.part(n) : now.startsWith('mate') ? this.mate(n) : this.stack(n)));
    this.root.replaceChildren(nav, pane);
    return this.root;
  }

  /** Updates messages, flags and live results without rebuilding the form, so typing is never interrupted. */
  refresh(): Evaluation {
    const e = evaluate(this.p), all = [...this.root.querySelectorAll<HTMLElement>('.message')];
    for (const m of all) { m.textContent = ''; m.classList.remove('needed'); }
    for (const x of this.root.querySelectorAll('[aria-invalid]')) x.removeAttribute('aria-invalid');
    const say = (i: Issue) => {
      const field = this.root.querySelector<HTMLElement>(`[data-path="${CSS.escape(i.path)}"]`), needed = i.message === 'is required';
      let box: Element | null | undefined = field?.matches('input, select') ? field.closest('.field')?.querySelector('.message') : field?.querySelector(':scope > .message');
      if (field?.matches('input, select') && !needed) field.setAttribute('aria-invalid', 'true');
      for (let path = i.path; !box && path.includes('.'); path = path.replace(/(\.[^.]*)$/, '')) {
        const item = this.root.querySelector(`[data-item="${CSS.escape(path)}"], [data-path="${CSS.escape(path)}"]`);
        box = item?.matches('.head') ? item.parentElement!.querySelector(':scope > .message') : item?.querySelector(':scope > .card-body > .message, :scope > .message');
      }
      if (box && !box.textContent) { box.textContent = needed ? 'Needed' : cap(i.message); box.classList.toggle('needed', needed); }
    };
    e.issues.forEach(say);
    for (const el of this.root.querySelectorAll<HTMLElement>('[data-nav], details.card')) {
      const path = el.dataset.nav ?? el.dataset.item!, count = e.issues.filter((i) => i.path === path || i.path.startsWith(`${path}.`)).length;
      el.querySelector('.flag')!.textContent = count ? `${count} to fix` : '';
    }
    for (const f of this.live) f(e);
    return e;
  }
}
