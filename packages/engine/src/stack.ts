import { isInternal, toleranceAt, type Limits, type Model } from './model.ts';
import { isFixed } from './patterns.ts';
import { fastenerSources, labelFor, sourcesFor, type SourceId } from './sources.ts';
import type { BoltedMate, ContactMate, DatumShift, FitMate, Float, Mate, Modifier, Stack, StackEnd, Units } from './types.ts';
import { EPS, fromMm, toMm } from './units.ts';

/** Actual sizes in mm, by variable id. */
type Sizes = Record<string, number>;
/**
 * One contribution to a stack, in mm: a displacement of offset(sizes) plus or minus half(sizes).
 * Terms that share a size variable are evaluated together, which keeps bonus, datum shift and float
 * tied to the size that causes them. half must be convex in each size.
 */
export interface Term {
  id: string; label: string; kind: 'dimension' | 'position' | 'runout' | 'play' | 'float' | 'datum shift' | 'size';
  vars: Record<string, Limits>;
  offset: (s: Sizes) => number;
  half: (s: Sizes) => number;
  distribution: 'normal' | 'uniform';
  /** In a radial stack, a direction-free offset rather than a change of radius. */
  vector: boolean;
}
export interface Edge { id: string; /** Shown to people; the id is used if absent. */ label?: string; from: string; to: string; directions: Stack['direction'][]; terms: (sign: 1 | -1) => Term[] }

/** Register a new mate type by supplying the edges it adds to the graph. */
export type MateEdges<M> = (model: Model, mate: M) => Edge[];
const MATES = new Map<string, MateEdges<any>>();
export const registerMateType = <M extends { type: string }>(type: M['type'], edges: MateEdges<M>): void => void MATES.set(type, edges);
export const mateTypes = (): string[] => [...MATES.keys()];

const zero = () => 0;
const BOTH: Stack['direction'][] = ['linear', 'radial'];

function floatTerm(id: string, label: string, float: Float | undefined, sign: number, vars: Record<string, Limits>, clearance: (s: Sizes) => number): Term[] {
  if (float === 'centered') return [];
  const c = (s: Sizes) => Math.max(0, clearance(s)) / 2;
  const biased = typeof float === 'object' ? float.biased : 0;
  return [{ id, label, kind: 'float', vars, distribution: 'uniform', vector: true,
    offset: biased ? (s) => sign * biased * c(s) : zero, half: biased ? zero : c }];
}
function positionTerm(model: Model, id: string, ref: string, base: number, modifier: Modifier | undefined): Term {
  const n = model.node(ref), bonus = modifier && modifier !== 'RFS' && !isFixed(n);
  const lim = bonus ? model.size(ref) : undefined;
  return { id, label: `${ref} position`, kind: 'position', vars: lim ? { [ref]: lim } : {}, distribution: 'normal', vector: true, offset: zero,
    half: lim ? (s) => toleranceAt(base, modifier, isInternal(n), lim, s[ref]!) / 2 : () => base / 2 };
}
function shiftTerm(model: Model, id: string, instance: string, shift: DatumShift, units: Units): Term {
  const ref = `${instance}.${shift.feature}`, b = toMm(shift.boundary, units);
  return { id: `${id}/shift`, label: `${ref} datum shift`, kind: 'datum shift', vars: { [ref]: model.size(ref) }, distribution: 'uniform', vector: true,
    offset: zero, half: (s) => Math.abs(s[ref]! - b) / 2 };
}

registerMateType<ContactMate>('contact', (_m, mate) => [{ id: mate.id, label: mate.name ?? mate.id, from: mate.a, to: mate.b, directions: ['linear'], terms: () => [] }]);

registerMateType<FitMate>('fit', (model, mate) => {
  const [i, e] = isInternal(model.node(mate.a)) ? [mate.a, mate.b] : [mate.b, mate.a];
  const round = model.node(i).feature?.kind === 'hole', vars = { [i]: model.size(i), [e]: model.size(e) };
  return [{ id: mate.id, label: mate.name ?? mate.id, from: mate.a, to: mate.b, directions: round ? BOTH : ['linear'],
    terms: (sign) => floatTerm(mate.id, `${mate.name ?? mate.id} float`, mate.float, sign, vars, (s) => s[i]! - s[e]!) }];
});

registerMateType<BoltedMate>('bolted', (model, mate) => {
  const f = model.fastener(mate.fastener), fv = `${mate.id}:fastener`, edges: Edge[] = [];
  const side = (ref: string, id: string, sign: number): Term[] => {
    const n = model.node(ref), p = n.pattern!;
    const pos = positionTerm(model, `${id}/${ref}/position`, ref, toMm(p.position.tolerance, n.units), p.position.modifier);
    if (isFixed(n)) return [pos];
    return [...floatTerm(`${id}/${ref}/float`, `${ref} bolt float`, mate.float, sign, { [ref]: model.size(ref), [fv]: { min: f.min, max: f.max } }, (s) => s[ref]! - s[fv]!), pos];
  };
  for (let i = 0; i < mate.patterns.length; i++)
    for (let j = i + 1; j < mate.patterns.length; j++) {
      const a = mate.patterns[i]!, b = mate.patterns[j]!, id = mate.patterns.length === 2 ? mate.id : `${mate.id}:${a}~${b}`;
      edges.push({ id, label: mate.name ?? mate.id, from: a, to: b, directions: BOTH, terms: (sign) => [...side(a, id, sign), ...side(b, id, sign)] });
    }
  return edges;
});

export function buildEdges(model: Model): Edge[] {
  const edges: Edge[] = model.dimensions().map(({ id, instance, units, dim, from, to }) => {
    const shift = dim.datumShift ? [shiftTerm(model, id, instance, dim.datumShift, units)] : [];
    const label = dim.name ? `${instance}: ${dim.name}` : id;
    if (dim.type === 'linear') {
      const up = dim.profile !== undefined ? dim.profile / 2 : dim.upper ?? 0, low = dim.profile !== undefined ? -dim.profile / 2 : dim.lower ?? 0;
      const mean = toMm(dim.nominal + (up + low) / 2, units), half = toMm((up - low) / 2, units);
      const ref = dim.positionOf === 'from' ? from : to, call = dim.positionOf ? model.node(ref).feature?.position : undefined;
      return { id, label, from, to, directions: ['linear'], terms: (sign) => [
        { id, label, kind: 'dimension', vars: {}, offset: () => sign * mean, half: () => half, distribution: 'normal', vector: false },
        ...(call ? [positionTerm(model, `${id}/position`, ref, toMm(call.tolerance, model.node(ref).units), call.modifier)] : []), ...shift] };
    }
    const call = model.node(to).feature?.position;
    const tol = dim.tolerance === undefined ? toMm(call?.tolerance ?? 0, model.node(to).units) : toMm(dim.tolerance, units), modifier = dim.tolerance === undefined ? call?.modifier : dim.modifier;
    const main: Term = dim.control === 'position' ? { ...positionTerm(model, id, to, tol, modifier), label: dim.name ? label : `${to} position` }
      : { id, label, kind: dim.control, vars: {}, offset: zero, half: () => tol / 2, distribution: dim.control === 'play' ? 'uniform' : 'normal', vector: true };
    return { id, label, from, to, directions: BOTH, terms: () => [main, ...shift] };
  });
  for (const mate of (model.project.mates ?? []) as Mate[]) {
    const make = MATES.get(mate.type);
    if (!make) throw new Error(`Unknown mate type "${mate.type}"`);
    edges.push(...make(model, mate));
  }
  return edges;
}

export interface Step { edge: Edge; sign: 1 | -1; from: string; to: string }
/** Simple paths between two features, shortest first, up to `limit`. */
export function findPaths(edges: Edge[], direction: Stack['direction'], start: string, end: string, limit = 20): Step[][] {
  const adj = new Map<string, Step[]>();
  const link = (s: Step) => adj.set(s.from, [...(adj.get(s.from) ?? []), s]);
  for (const edge of edges) if (edge.directions.includes(direction)) {
    link({ edge, sign: 1, from: edge.from, to: edge.to });
    link({ edge, sign: -1, from: edge.to, to: edge.from });
  }
  const found: Step[][] = [];
  let frontier: Step[][] = [[]], work = 0;
  while (frontier.length && found.length < limit) {
    const next: Step[][] = [];
    for (const path of frontier) {
      const here = path.at(-1)?.to ?? start;
      if (here === end) { found.push(path); continue; }
      for (const s of adj.get(here) ?? []) if (s.to !== start && !path.some((q) => q.to === s.to)) next.push([...path, s]);
      if (++work > 100_000) return found.slice(0, limit);
    }
    frontier = next;
  }
  return found.slice(0, limit);
}

export interface Contributor { id: string; label: string;
  /** False for a radial offset, which acts in any direction and does not move the mean. */
  alongStack: boolean;
  /** Table sizes behind this contributor, such as "20 H7", and their references. */
  tableSizes: string[]; sources: SourceId[];
  kind: Term['kind']; distribution: 'normal' | 'uniform'; mean: number; plusMinus: number; rssShare: number; worstCaseShare: number }
/** One link of the stack in travel order: an end surface, a dimension or a mate. */
export interface ChainLink {
  id: string; label: string; from: string; to: string; kind: 'surface' | 'dimension' | 'mate';
  /** Mean travel along the stack, and the sum of this link's contributions. */
  mean: number; plusMinus: number;
  contributors: string[];
}
export interface MonteCarloResult {
  samples: number; seed: number; mean: number; standardDeviation: number;
  /** 0.135 and 99.865 percentiles. In a radial stack: tightest and widest points around the circumference. */
  low: number; high: number;
  /** Fraction of samples inside the limits, when limits are set. */
  yield?: number;
}
/** `limited` means the statistical range reached past the worst case and was held to it. */
export type Rss = Limits & { plusMinus: number; limited: boolean; pass?: boolean };
export interface StackResult {
  id: string; name: string; direction: Stack['direction']; path: string[]; chain: ChainLink[]; otherPaths: string[][];
  mean: number;
  /** Radial stacks: how far biased fits push the parts off centre. */
  offCentre: number;
  limits?: { min?: number; max?: number };
  worstCase: Limits & { pass?: boolean }; rss: Rss; rssFactored: Rss & { factor: number };
  monteCarlo: MonteCarloResult; contributors: Contributor[]; warnings: string[];
}

const midpoint = (vars: Record<string, Limits>): Sizes => Object.fromEntries(Object.entries(vars).map(([k, v]) => [k, (v.min + v.max) / 2]));
function corners(vars: Record<string, Limits>): Sizes[] {
  const keys = Object.keys(vars).filter((k) => vars[k]!.max > vars[k]!.min);
  if (keys.length > 18) throw new Error('Too many linked sizes for an exact worst case (limit 18)');
  const base = midpoint(vars);
  return Array.from({ length: 2 ** keys.length }, (_, n) => {
    const s = { ...base };
    keys.forEach((k, i) => (s[k] = n & (1 << i) ? vars[k]!.max : vars[k]!.min));
    return s;
  });
}
/** Groups terms that share sizes, directly or through each other. */
function groups(terms: Term[]): { terms: Term[]; vars: Record<string, Limits> }[] {
  let out: { terms: Term[]; vars: Record<string, Limits> }[] = [];
  for (const t of terms) {
    const hit = out.filter((g) => Object.keys(t.vars).some((k) => k in g.vars));
    out = [...out.filter((g) => !hit.includes(g)), { terms: [...hit.flatMap((g) => g.terms), t], vars: Object.assign({}, ...hit.map((g) => g.vars), t.vars) }];
  }
  return out;
}
/** `flip` reverses direction-free offsets, to look at the opposite side of a radial stack. */
function extremes(terms: Term[], vars: Record<string, Limits>, flip = false): Limits {
  let min = Infinity, max = -Infinity;
  for (const s of corners(vars)) {
    let o = 0, h = 0;
    for (const t of terms) { o += (flip && t.vector ? -1 : 1) * t.offset(s); h += t.half(s); }
    min = Math.min(min, o - h); max = Math.max(max, o + h);
  }
  return { min, max };
}

/** Small seeded generator (mulberry32), so results repeat exactly. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function monteCarlo(terms: Term[], stack: Stack, u: Units, samples: number, seed: number): MonteCarloResult {
  const rnd = random(seed), radial = stack.direction === 'radial';
  const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
  const unit = () => { let z; do z = gauss() / 3; while (Math.abs(z) > 1); return z; }; // +/-3 sigma, truncated at the limits
  const vars = Object.entries(Object.assign({}, ...terms.map((t) => t.vars)) as Record<string, Limits>);
  const dist = terms.map((t) => stack.distributions?.[t.id] ?? t.distribution);
  const lo = new Float64Array(samples), hi = new Float64Array(samples), sizes: Sizes = {};
  const min = stack.limits?.min === undefined ? -Infinity : toMm(stack.limits.min, u) - EPS;
  const max = stack.limits?.max === undefined ? Infinity : toMm(stack.limits.max, u) + EPS;
  let sum = 0, sq = 0, good = 0;
  for (let n = 0; n < samples; n++) {
    for (const [k, v] of vars) sizes[k] = (v.min + v.max) / 2 + (unit() * (v.max - v.min)) / 2;
    let r = 0, x = 0, y = 0;
    for (let i = 0; i < terms.length; i++) {
      const t = terms[i]!, h = t.half(sizes), o = t.offset(sizes);
      if (!radial || !t.vector) { r += o + (h ? h * (dist[i] === 'uniform' ? 2 * rnd() - 1 : unit()) : 0); continue; }
      x += o;
      if (!h) continue;
      let dx, dy;
      do { if (dist[i] === 'uniform') { dx = 2 * rnd() - 1; dy = 2 * rnd() - 1; } else { dx = gauss() / 3; dy = gauss() / 3; } } while (dx * dx + dy * dy > 1);
      x += h * dx; y += h * dy;
    }
    const e = Math.hypot(x, y);
    lo[n] = r - e; hi[n] = r + e;
    const v = r + x;
    sum += v; sq += v * v;
    if (lo[n]! >= min && hi[n]! <= max) good++;
  }
  lo.sort(); hi.sort();
  const mean = sum / samples, at = (a: Float64Array, q: number) => a[Math.min(samples - 1, Math.max(0, Math.round(q * (samples - 1))))]!;
  return { samples, seed, mean: fromMm(mean, u), standardDeviation: fromMm(Math.sqrt(Math.max(0, sq / samples - mean * mean)), u),
    low: fromMm(at(lo, 0.00135), u), high: fromMm(at(hi, 0.99865), u), ...(stack.limits ? { yield: good / samples } : {}) };
}

function endTerm(model: Model, stack: Stack, end: StackEnd, sign: 1 | -1): Term[] {
  if (!end.side || end.side === 'center') return [];
  const lim = model.size(end.ref), dir = stack.direction === 'radial' ? 1 : end.side === '+' ? 1 : -1;
  return [{ id: `${end.ref}/size`, label: `${end.ref} size`, kind: 'size', vars: { [end.ref]: lim }, distribution: 'normal', vector: false,
    offset: (s) => (sign * dir * s[end.ref]!) / 2, half: zero }];
}

export interface StackOptions { samples?: number; seed?: number }

/** The result is end minus start, in project units. */
export function analyzeStack(model: Model, stack: Stack, options: StackOptions = {}, edges = buildEdges(model)): StackResult {
  const u = model.project.units, warnings: string[] = [];
  const { samples = 100_000, seed = 1 } = options;
  if (!Number.isInteger(samples) || samples < 1) throw new Error('samples must be a positive whole number');
  model.node(stack.start.ref); model.node(stack.end.ref);
  const paths = findPaths(edges, stack.direction, stack.start.ref, stack.end.ref);
  let path = paths[0];
  if (stack.path) {
    let here = stack.start.ref;
    path = stack.path.map((id) => {
      const edge = edges.find((e) => e.id === id);
      if (!edge) throw new Error(`Stack "${stack.id}": unknown path step "${id}"`);
      if (!edge.directions.includes(stack.direction)) throw new Error(`Stack "${stack.id}": "${id}" cannot be used in a ${stack.direction} stack`);
      if (edge.from !== here && edge.to !== here) throw new Error(`Stack "${stack.id}": "${id}" does not connect to "${here}"`);
      const forward = edge.from === here, step: Step = { edge, sign: forward ? 1 : -1, from: here, to: forward ? edge.to : edge.from };
      here = step.to;
      return step;
    });
    if (here !== stack.end.ref) throw new Error(`Stack "${stack.id}": path ends at "${here}", not "${stack.end.ref}"`);
  } else if (!path) throw new Error(`Stack "${stack.id}": no ${stack.direction} path from "${stack.start.ref}" to "${stack.end.ref}"`);
  else if (paths.length > 1) warnings.push(`${paths.length - 1} other path(s) connect these features; the shortest was used. Set "path" to choose.`);

  const dims = new Set(model.dimensions().map((d) => d.id));
  const surface = (end: StackEnd) => ({ id: `${end.ref}/size`, label: `${end.ref} ${stack.direction === 'radial' ? 'radius' : 'half size'}`, from: end.ref, to: end.ref, kind: 'surface' as const });
  const links = [{ ...surface(stack.start), terms: endTerm(model, stack, stack.start, -1) },
    ...path!.map((s) => ({ id: s.edge.id, label: s.edge.label ?? s.edge.id, from: s.from, to: s.to, kind: dims.has(s.edge.id) ? 'dimension' as const : 'mate' as const, terms: s.edge.terms(s.sign) })),
    { ...surface(stack.end), terms: endTerm(model, stack, stack.end, 1) }].filter((l) => l.kind !== 'surface' || l.terms.length);
  const terms = links.flatMap((l) => l.terms);
  for (const id of Object.keys(stack.distributions ?? {})) if (!terms.some((t) => t.id === id)) throw new Error(`Stack "${stack.id}": distribution set for unknown contributor "${id}"`);

  const radial = stack.direction === 'radial', linked = groups(terms);
  const worst = (flip: boolean) => linked.map((g) => extremes(g.terms, g.vars, flip)).reduce((a, b) => ({ min: a.min + b.min, max: a.max + b.max }), { min: 0, max: 0 });
  const [one, other] = [worst(false), worst(radial)];
  const wc = { min: Math.min(one.min, other.min), max: Math.max(one.max, other.max) };
  const each = terms.map((t) => { const e = extremes([t], t.vars); return { t, mean: (e.min + e.max) / 2, half: (e.max - e.min) / 2 }; });
  // In a radial stack a biased fit pushes the parts off centre: tighter on one side, wider on the other.
  const offCentre = radial ? Math.abs(each.reduce((a, c) => a + (c.t.vector ? c.mean : 0), 0)) : 0;
  const mean = each.reduce((a, c) => a + (radial && c.t.vector ? 0 : c.mean), 0), total = each.reduce((a, c) => a + c.half, 0), sq = each.reduce((a, c) => a + c.half ** 2, 0);
  const spread = Math.sqrt(sq), factor = stack.rssFactor ?? 1.5;
  // Linked contributions or the safety factor can push RSS past what the parts allow, so it is held to the worst case.
  const statistical = (k: number): Rss => {
    const lo = mean - offCentre - k * spread, hi = mean + offCentre + k * spread, r = { min: Math.max(wc.min, lo), max: Math.min(wc.max, hi) };
    return { ...out(r), plusMinus: fromMm(k * spread, u), limited: lo < wc.min - EPS || hi > wc.max + EPS, ...inside(r) };
  };
  const fastener = new Map<string, string>((model.project.mates ?? []).flatMap((m) => (m.type === 'bolted' ? [[`${m.id}:fastener`, m.fastener] as const] : [])));
  const origin = (t: Term) => {
    const ids = Object.keys(t.vars), tableSizes = ids.flatMap((k) => (fastener.has(k) ? (fastenerSources(model, fastener.get(k)!).length ? [fastener.get(k)!] : []) : labelFor(model, k) ?? []));
    return { tableSizes, sources: [...new Set(ids.flatMap((k) => (fastener.has(k) ? fastenerSources(model, fastener.get(k)!) : model.nodes.has(k) ? sourcesFor(model, k) : [])))] };
  };
  const inside = (r: Limits) => (stack.limits ? { pass: r.min >= toMm(stack.limits.min ?? -Infinity, u) - EPS && r.max <= toMm(stack.limits.max ?? Infinity, u) + EPS } : {});
  const out = (r: Limits) => ({ min: fromMm(r.min, u), max: fromMm(r.max, u) });
  return {
    id: stack.id, name: stack.name ?? stack.id, direction: stack.direction,
    path: path!.map((s) => s.edge.id),
    chain: links.map(({ terms: own, ...link }) => {
      const mine = each.filter((e) => own.includes(e.t));
      return { ...link, mean: fromMm(mine.reduce((a, e) => a + (radial && e.t.vector ? 0 : e.mean), 0), u), plusMinus: fromMm(mine.reduce((a, e) => a + e.half, 0), u), contributors: own.map((t) => t.id) };
    }),
    otherPaths: paths.map((p) => p.map((s) => s.edge.id)).filter((p) => p.join('|') !== path!.map((s) => s.edge.id).join('|')),
    mean: fromMm(mean, u), offCentre: fromMm(offCentre, u), ...(stack.limits ? { limits: stack.limits } : {}), worstCase: { ...out(wc), ...inside(wc) }, rss: statistical(1), rssFactored: { factor, ...statistical(factor) },
    monteCarlo: monteCarlo(terms, stack, u, samples, seed),
    contributors: each.map(({ t, mean, half }) => ({ id: t.id, label: t.label, kind: t.kind, alongStack: !(radial && t.vector), distribution: stack.distributions?.[t.id] ?? t.distribution, ...origin(t), mean: fromMm(mean, u), plusMinus: fromMm(half, u),
      rssShare: sq ? half ** 2 / sq : 0, worstCaseShare: total ? half / total : 0 })).sort((a, b) => b.plusMinus - a.plusMinus),
    warnings,
  };
}
