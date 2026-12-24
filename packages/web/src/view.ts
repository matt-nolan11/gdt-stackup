import type { FitResult, PatternResult, ProjectResult, StackResult, SourceId } from '@gdt-stackup/engine';
import { h, svg } from './dom.ts';
import { helpLink } from './guide.ts';
import { sourceIcon, sourceList } from './sources.ts';

const verdict = (p: boolean | undefined) => p !== undefined && h('strong', { class: p ? 'pass' : 'fail' }, p ? 'Pass' : 'Fail');
/** Floating joints that pass only by sharing clearance say so. */
const jointVerdict = (p: PatternResult) => (p.pass && p.sharesClearance ? h('strong', { class: 'shared' }, 'Passes by sharing clearance') : verdict(p.pass));
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
type Num = (v: number) => string;

/** A table size with its info icon, e.g. "20 H7 (i)". */
const tableSize = (label: string | undefined, ids: SourceId[]) => label ? h('span', { class: 'table-size' }, label, sourceIcon(ids, label)) : null;

const from = (label: string | undefined, ids: SourceId[]) => (label ? [' from ', tableSize(label, ids)] : []);

export const stackRanges = (s: StackResult, n: Num, monteCarlo = true): HTMLElement => ranges([{ label: 'Worst case', ...s.worstCase, kind: 'worst' }, { label: 'RSS', ...s.rss },
  { label: `RSS × ${s.rssFactored.factor}`, ...s.rssFactored }, ...(monteCarlo ? [{ label: 'Monte Carlo', min: s.monteCarlo.low, max: s.monteCarlo.high }] : [])],
[{ at: s.mean, kind: 'mean' }, ...[s.limits?.min, s.limits?.max].flatMap((v) => (v === undefined ? [] : [{ at: v, kind: 'limit' }]))], n);

export const chainNote = (s: StackResult): string => `Arrows are to scale. The dashed line marks the start, and a dot is a step with little or no travel.${s.direction === 'radial' ? ' Offsets between axes can act in any direction.' : ''}`;
/** The stack in travel order. Tolerances are numbers, since they would be too small to see at this scale. */
export function chainView(s: StackResult, n: Num): HTMLElement {
  let at = 0;
  const rows = [...s.chain.map((c) => { const a = at; at += c.mean; return { label: c.label, a, b: at, value: c.kind === 'mate' && !c.contributors.length ? 'contact' : `${n(c.mean)} ± ${n(c.plusMinus)}`, total: false }; }),
    { label: 'Result, mean', a: 0, b: s.mean, value: n(s.mean), total: true }];
  const all = rows.flatMap((r) => [r.a, r.b]), lo = Math.min(...all), hi = Math.max(...all), x = (v: number) => (hi > lo ? 4 + ((v - lo) / (hi - lo)) * 92 : 50), pc = (v: number) => `${x(v)}%`;
  return h('div', { class: 'chain' }, ...rows.map((r, i) => {
    const short = Math.abs(x(r.b) - x(r.a)) < 3, tip = r.total ? 'tip-total' : 'tip';
    return h('div', { class: r.total ? 'link total' : 'link' }, h('span', { class: 'link-name' }, r.label), svg('svg', { class: 'track', 'aria-hidden': 'true' },
      svg('defs', {}, svg('marker', { id: tip, viewBox: '0 0 8 8', refX: 7, refY: 4, markerWidth: 9, markerHeight: 9, markerUnits: 'userSpaceOnUse', orient: 'auto' }, svg('path', { d: 'M0 0L8 4L0 8z' }))),
      svg('line', { class: 'origin', x1: pc(0), x2: pc(0), y1: i ? '0' : '50%', y2: r.total ? '50%' : '100%' }),
      i > 0 && svg('line', { class: 'joint', x1: pc(r.total ? r.b : r.a), x2: pc(r.total ? r.b : r.a), y1: '0', y2: '50%' }), i < rows.length - 1 && svg('line', { class: 'joint', x1: pc(r.b), x2: pc(r.b), y1: '50%', y2: '100%' }),
      svg('line', { class: 'travel', x1: pc(r.a), x2: pc(r.b), y1: '50%', y2: '50%', 'marker-end': short ? undefined : `url(#${tip})` }), short && svg('circle', { cx: pc(r.b), cy: '50%', r: 3.5 })), h('span', { class: 'link-value' }, r.value));
  }));
}

/** Horizontal ranges on one shared scale, drawn in percent so it needs no measuring. */
function ranges(rows: { label: string; min: number; max: number; pass?: boolean | undefined; kind?: string }[], marks: { at: number; kind: string }[], n: Num): HTMLElement {
  const all = [...rows.flatMap((r) => [r.min, r.max]), ...marks.map((m) => m.at)], lo = Math.min(...all), hi = Math.max(...all), pad = (hi - lo) * 0.03 || 1;
  const x = (v: number) => ((v - lo + pad) / (hi - lo + 2 * pad)) * 100;
  return h('div', { class: 'ranges' }, ...rows.map((r) => h('div', { class: 'range' }, h('span', { class: 'range-name' }, r.label),
    svg('svg', { class: 'track', 'aria-hidden': 'true' }, svg('rect', { class: `span ${r.kind ?? ''}`, x: `${x(r.min)}%`, width: `${Math.max(0.6, x(r.max) - x(r.min))}%`, y: '30%', height: '40%' }),
      ...marks.map((m) => svg('line', { class: m.kind, x1: `${x(m.at)}%`, x2: `${x(m.at)}%`, y1: '0', y2: '100%' }))),
    h('span', { class: 'range-value' }, `${n(r.min)} to ${n(r.max)}`), h('span', { class: 'range-check' }, verdict(r.pass)))));
}

function table(head: string[], right: number[], rows: (Node | string | null | false)[][], caption: string): HTMLElement {
  const cls = (i: number) => (right.includes(i) ? 'num' : undefined);
  return h('div', { class: 'scroll', tabindex: '0', role: 'region', 'aria-label': caption }, h('table', {}, h('thead', {}, h('tr', {}, ...head.map((t, i) => h('th', { scope: 'col', class: cls(i) }, t)))),
    h('tbody', {}, ...rows.map((r) => h('tr', {}, ...r.map((c, i) => h(i ? 'td' : 'th', { class: cls(i), scope: i ? undefined : 'row' }, c)))))));
}

function fits(r: ProjectResult, n: Num): HTMLElement {
  const size = (ref: string, z: FitResult['internalSize'], label: string | undefined, ids: SourceId[]) =>
    h('div', {}, h('span', { class: 'ref' }, ref), h('span', {}, `${n(z.min)} to ${n(z.max)}`), tableSize(label, ids));
  return h('section', { class: 'block', id: 'fits' }, h('h2', {}, 'Fits ', helpLink('fits', 'fits')), table(['Fit', 'Hole or slot', 'Pin or tab', 'Clearance', 'Type', 'Result'], [3], r.fits.map((f) => [f.name,
    size(f.internal, f.internalSize, f.internalLabel, f.internalSources), size(f.external, f.externalSize, f.externalLabel, f.externalSources),
    h('div', {}, h('span', {}, `${n(f.minClearance)} to ${n(f.maxClearance)}`), f.boundary ? h('span', { class: 'ref' }, `boundary margin ${n(f.boundary.margin)}`) : null), cap(f.type), verdict(f.pass)]), 'Fits'),
    r.fits.some((f) => f.minClearance < 0) && h('p', { class: 'quiet' }, 'Negative clearance is interference.'));
}

function pattern(p: PatternResult, n: Num): HTMLElement {
  return h('article', { class: 'item' }, h('div', { class: 'item-head' }, h('h3', {}, p.name), jointVerdict(p)),
    h('p', {}, `${cap(p.case)} joint, ${p.count} of `, h('span', { class: 'table-size' }, p.fastener, sourceIcon(p.fastenerSources, p.fastener)), `maximum diameter ${n(p.fastenerMax)}`),
    ...p.pairs.map((q) => {
      const full = Math.max(q.used, q.available, 1e-12), w = (v: number) => `${(Math.max(0, v) / full) * 100}%`;
      return h('div', { class: 'pair' },
        h('p', {}, h('b', {}, q.first), ` position ${n(q.firstTolerance)}, hole ${n(q.firstHole)}`, ...from(q.firstLabel, q.firstSources)),
        h('p', {}, h('b', {}, q.second), ` position ${n(q.secondTolerance)}`, q.tiltFactor > 1 ? ` multiplied by ${q.tiltFactor.toFixed(3)} for tilt` : '', q.secondHole === undefined ? '' : `, hole ${n(q.secondHole)}`, ...from(q.secondLabel, q.secondSources)),
        svg('svg', { class: 'budget', role: 'img', 'aria-label': `Uses ${n(q.used)} of ${n(q.available)}` }, svg('rect', { class: 'room', width: w(q.available), height: '100%' }), svg('rect', { class: q.pass ? 'span' : 'span over', width: w(q.used), y: '25%', height: '50%' })),
        h('dl', { class: 'facts' }, ...([['Tolerance used', q.used], ['Available', q.available], ['Margin', q.margin], ['Smallest hole that passes', q.minFirstHole], ...(q.ownMargins ? [[`${q.first} alone`, q.ownMargins[0]], [`${q.second} alone`, q.ownMargins[1]]] as [string, number][] : [])] as [string, number][]).map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, n(v))))));
    }), ...p.warnings.map((t) => h('p', { class: 'note' }, `${t}.`)));
}

function stack(s: StackResult, n: Num): HTMLElement {
  const m = s.monteCarlo;
  const lim = [s.limits?.min !== undefined && `at least ${n(s.limits.min)}`, s.limits?.max !== undefined && `at most ${n(s.limits.max)}`].filter(Boolean).join(' and ');
  return h('article', { class: 'item' }, h('h3', {}, s.name), h('p', {}, `${cap(s.direction)} stack, mean ${n(s.mean)}${lim ? `, required ${lim}` : ''}.`),
    stackRanges(s, n),
    h('p', { class: 'quiet' }, `The thin line is the mean${lim ? ' and the dashed line is the limit' : ''}. Monte Carlo shows the middle 99.73% of ${m.samples.toLocaleString('en-US')} samples${m.yield === undefined ? '' : `; ${(100 * m.yield).toFixed(2)}% were within limits`}.${s.rssFactored.limited ? ' The factored RSS reached the worst case and stops there.' : ''}`),
    h('h4', {}, 'Path'), chainView(s, n), h('p', { class: 'quiet' }, chainNote(s)),
    h('h4', {}, 'Contributors, largest first'),
    table(['Contributor', 'Table size', 'Mean', '±', 'Share of RSS'], [2, 3, 4], s.contributors.map((c) => [c.label, c.tableSizes.length ? tableSize(c.tableSizes.join(', '), c.sources) : null, n(c.mean), n(c.plusMinus),
      h('span', { class: 'share' }, svg('svg', { 'aria-hidden': 'true' }, svg('rect', { class: 'span', width: `${100 * c.rssShare}%`, height: '100%' })), h('span', {}, `${(100 * c.rssShare).toFixed(1)}%`))]), `Contributors to ${s.name}`),
    ...s.warnings.map((t) => h('p', { class: 'note' }, t)));
}

export function resultView(r: ProjectResult): HTMLElement[] {
  const n: Num = (v) => (v === 0 ? 0 : v).toFixed(r.units === 'mm' ? 4 : 5);
  const checks = [...r.fits, ...r.patterns, ...r.stacks.map((s) => ({ pass: s.worstCase.pass }))].filter((c) => c.pass !== undefined), failed = checks.filter((c) => !c.pass).length;
  return [
    h('div', { class: 'intro' }, h('h1', {}, r.name), h('p', {}, `${r.standard}, values in ${r.units === 'mm' ? 'millimeters' : 'inches'}. `,
      checks.length ? h('span', { class: failed ? 'fail' : 'pass' }, failed ? `${failed} of ${checks.length} checks fail.` : `${checks.length === 1 ? 'The only check passes' : `All ${checks.length} checks pass`}.`) : 'No limits are set, so nothing is judged.')),
    ...(r.stacks.length ? [h('section', { class: 'block', id: 'stacks' }, h('h2', {}, r.stacks.length > 1 ? 'Stacks' : 'Stack', ' ', helpLink('results', 'reading stack results')), ...r.stacks.map((s) => stack(s, n)))] : []),
    ...(r.patterns.length ? [h('section', { class: 'block', id: 'patterns' }, h('h2', {}, 'Bolt patterns', sourceIcon(['fastenerFormulas'], 'the fastener formulas'), helpLink('bolts', 'bolted joints')), ...r.patterns.map((p) => pattern(p, n)))] : []),
    ...(r.fits.length ? [fits(r, n)] : []),
    sourceList(r.sources),
  ];
}
