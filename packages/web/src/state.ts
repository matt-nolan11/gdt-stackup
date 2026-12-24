/** Project editing without any page code, so it can be tested on its own. Drafts may be incomplete. */
import { analyzeProject, type Step, analyzeStack, buildEdges, Model, validateProject, type Edge, type Issue, type Project, type Stack, type ProjectResult } from '@gdt-stackup/engine';

export type Obj = Record<string, any>;
export type Draft = Obj;
export const items = (o: Obj, key: string): Obj[] => (Array.isArray(o[key]) ? o[key] : []);
export const blank = (): Draft => ({ schemaVersion: 1, name: 'Untitled project', units: 'mm', standard: 'ASME Y14.5-2018', parts: [], mates: [], stacks: [] });

/** Reads "0.25", "-.005", "1/4" and "1 1/4". Anything else comes back as typed, for validation to flag. */
export function parseNumber(text: string): number | string | null {
  const t = text.trim().replace(/\u2212/g, '-');
  if (!t) return null;
  const f = /^([+-]?)(?:(\d+)[ -])?(\d+)\/(\d+)$/.exec(t);
  if (f && Number(f[4])) return (f[1] === '-' ? -1 : 1) * (Number(f[2] ?? 0) + Number(f[3]) / Number(f[4]));
  return /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t) ? Number(t) : text;
}

export function unique(want: string, taken: Iterable<string>): string {
  const used = new Set(taken);
  if (!used.has(want)) return want;
  let n = 2;
  while (used.has(`${want} ${n}`)) n++;
  return `${want} ${n}`;
}

/** Names a part goes by in the assembly: its copies, or just itself. */
export const copiesOf = (p: Draft, part: string): string[] => {
  const listed = items(p, 'instances').filter((i) => i.part === part).map((i) => i.id);
  return listed.length ? listed : [part];
};
export const assemblyNames = (p: Draft): string[] => items(p, 'parts').flatMap((x) => copiesOf(p, x.id));

function mapRefs(p: Draft, fn: (ref: string) => string): void {
  for (const m of items(p, 'mates')) {
    for (const k of ['a', 'b']) if (m[k]) m[k] = fn(m[k]);
    if (m.patterns) m.patterns = m.patterns.map((r: string) => r && fn(r));
  }
  for (const s of items(p, 'stacks')) for (const k of ['start', 'end']) if (s[k]?.ref) s[k].ref = fn(s[k].ref);
}
/** Path steps and distribution keys are built from references joined by : ~ and /. */
function mapSteps(p: Draft, fn: (token: string) => string): void {
  const each = (s: string) => s.split(/([:~/])/).map((t, i) => (i % 2 ? t : fn(t))).join('');
  for (const s of items(p, 'stacks')) {
    if (s.path) s.path = s.path.map(each);
    if (s.distributions) s.distributions = Object.fromEntries(Object.entries(s.distributions).map(([k, v]) => [each(k), v]));
  }
}
const both = (p: Draft, fn: (t: string) => string) => { mapRefs(p, fn); mapSteps(p, fn); };

export function renameCopy(p: Draft, from: string, to: string): void {
  for (const i of items(p, 'instances')) if (i.id === from) i.id = to;
  both(p, (t) => (t.startsWith(`${from}.`) ? to + t.slice(from.length) : t));
}
export function renamePart(p: Draft, part: Obj, to: string): void {
  const from = part.id, listed = items(p, 'instances').some((i) => i.part === from);
  part.id = to;
  for (const i of items(p, 'instances')) if (i.part === from) i.part = to;
  if (!listed) both(p, (t) => (t.startsWith(`${from}.`) ? to + t.slice(from.length) : t));
}
/** Renames a feature, pattern or dimension and everything that points at it. */
export function renameInPart(p: Draft, part: Obj, item: Obj, to: string, kind: 'feature' | 'dimension'): void {
  const from = item.id, names = copiesOf(p, part.id);
  item.id = to;
  if (kind === 'feature') {
    for (const d of items(part, 'dimensions')) {
      for (const k of ['from', 'to']) if (d[k] === from) d[k] = to;
      if (d.datumShift?.feature === from) d.datumShift.feature = to;
    }
    for (const d of items(part, 'datums')) if (d.feature === from) d.feature = to;
  }
  const swap = (t: string) => (names.some((n) => t === `${n}.${from}`) ? `${t.slice(0, -from.length)}${to}` : t);
  if (kind === 'feature') mapRefs(p, swap);
  mapSteps(p, swap);
}
export function renameMate(p: Draft, mate: Obj, to: string): void {
  const from = mate.id;
  mate.id = to;
  mapSteps(p, (t) => (t === from ? to : t));
}

export interface Removed { mates: number; stacks: number; dimensions: number }
/** Drops mates and stacks that point at something gone, and lets affected stacks find a new path. */
function sweep(p: Draft, gone: (ref: string) => boolean, step: (id: string) => boolean): Removed {
  const out = { mates: 0, stacks: 0, dimensions: 0 }, lost = new Set<string>();
  if (p.mates) p.mates = p.mates.filter((m: Obj) => {
    if (m.type === 'bolted') {
      const left = (m.patterns ?? []).filter((r: string) => !r || !gone(r));
      const changed = left.length < (m.patterns ?? []).length;
      if (changed) lost.add(m.id);
      if (!changed || left.length >= 2) { m.patterns = left; return true; }
    } else if (!(m.a && gone(m.a)) && !(m.b && gone(m.b))) return true;
    lost.add(m.id); out.mates++;
    return false;
  });
  if (p.stacks) p.stacks = p.stacks.filter((s: Obj) => {
    if ([s.start?.ref, s.end?.ref].some((r) => r && gone(r))) { out.stacks++; return false; }
    const hit = (id: string) => id.split(/[:~/]/).some((t) => lost.has(t) || step(t) || gone(t));
    if (s.path?.some(hit)) delete s.path;
    if (s.distributions) { s.distributions = Object.fromEntries(Object.entries(s.distributions).filter(([k]) => !hit(k))); if (!Object.keys(s.distributions).length) delete s.distributions; }
    return true;
  });
  return out;
}
const never = () => false;
export function removePart(p: Draft, part: Obj): Removed {
  const names = copiesOf(p, part.id);
  p.parts = p.parts.filter((x: Obj) => x !== part);
  if (p.instances) p.instances = p.instances.filter((i: Obj) => i.part !== part.id);
  return sweep(p, (r) => names.some((n) => r.startsWith(`${n}.`)), never);
}
export function removeCopy(p: Draft, id: string): Removed {
  const copy = p.instances.find((i: Obj) => i.id === id);
  p.instances = p.instances.filter((i: Obj) => i !== copy);
  const left = p.instances.filter((i: Obj) => i.part === copy.part);
  if (left.length === 1 && left[0].id === copy.part) p.instances = p.instances.filter((i: Obj) => i !== left[0]);
  return sweep(p, (r) => r.startsWith(`${id}.`), never);
}
export function addCopy(p: Draft, part: Obj): string {
  p.instances ??= [];
  if (!p.instances.some((i: Obj) => i.part === part.id)) p.instances.push({ id: part.id, part: part.id });
  const id = unique(part.id, assemblyNames(p));
  p.instances.push({ id, part: part.id });
  return id;
}
export function removeFeature(p: Draft, part: Obj, item: Obj): Removed {
  const names = copiesOf(p, part.id), refs = new Set(names.map((n) => `${n}.${item.id}`)), dims = new Set<string>();
  for (const k of ['features', 'patterns']) if (part[k]) part[k] = part[k].filter((f: Obj) => f !== item);
  if (part.datums) part.datums = part.datums.filter((d: Obj) => d.feature !== item.id);
  if (part.dimensions) part.dimensions = part.dimensions.filter((d: Obj) => {
    if (![d.from, d.to, d.datumShift?.feature].includes(item.id)) return true;
    names.forEach((n) => dims.add(`${n}.${d.id}`));
    return false;
  });
  return { ...sweep(p, (r) => refs.has(r), (s) => dims.has(s)), dimensions: dims.size / names.length };
}
export function removeDimension(p: Draft, part: Obj, dim: Obj): Removed {
  const ids = new Set(copiesOf(p, part.id).map((n) => `${n}.${dim.id}`));
  part.dimensions = part.dimensions.filter((d: Obj) => d !== dim);
  return sweep(p, never, (s) => ids.has(s));
}
export function removeMate(p: Draft, mate: Obj): Removed {
  p.mates = p.mates.filter((m: Obj) => m !== mate);
  return sweep(p, never, (s) => s === mate.id);
}

/** Everything a stack from `start` could end at. */
export function reachable(edges: Edge[], direction: Stack['direction'], start: string): Set<string> {
  const seen = new Set([start]), queue = [start];
  for (let at = queue.pop(); at !== undefined; at = queue.pop())
    for (const e of edges) if (e.directions.includes(direction)) for (const [a, b] of [[e.from, e.to], [e.to, e.from]] as const) if (a === at && !seen.has(b)) { seen.add(b); queue.push(b); }
  return seen;
}

export type PathReason = { kind: 'dimensions'; part: string; names: string[] } | { kind: 'contacts' | 'mates'; ids: string[]; names: string[] };
/** Why several paths join the same two ends, judged from where each one leaves the shortest. */
export function explainPaths(model: Model, paths: Step[][]): PathReason[] {
  const dims = new Map(model.dimensions().map((d) => [d.id, d])), mates = new Map((model.project.mates ?? []).map((m) => [m.id, m])), out = new Map<string, PathReason>();
  for (const other of paths.slice(1)) {
    const [a, b] = [paths[0]!, other].map((q) => new Map(q.map((s) => [s.edge.id, s.edge])));
    const loop = [...[...a!.values()].filter((e) => !b!.has(e.id)), ...[...b!.values()].filter((e) => !a!.has(e.id))];
    const joins = [...new Set(loop.filter((e) => !dims.has(e.id)).map((e) => e.id.split(':')[0]!))].flatMap((id) => mates.get(id) ?? []);
    const add = (r: PathReason) => out.set(JSON.stringify(r.kind === 'dimensions' ? [r.kind, r.part, [...r.names].sort()] : [r.kind, [...r.ids].sort()]), r);
    if (!joins.length) for (const part of new Set(loop.map((e) => dims.get(e.id)!.instance))) add({ kind: 'dimensions', part, names: loop.filter((e) => dims.get(e.id)!.instance === part).map((e) => dims.get(e.id)!.dim.name ?? dims.get(e.id)!.dim.id) });
    else {
      const contacts = joins.filter((m) => m.type === 'contact'), pick = contacts.length > 1 ? contacts : joins;
      add({ kind: contacts.length > 1 ? 'contacts' : 'mates', ids: pick.map((m) => m.id), names: pick.map((m) => m.name ?? m.id) });
    }
  }
  return [...out.values()];
}
/** Replaces a contact that cannot be relied on with a stack that must keep its faces apart. Returns the stack's index. */
export function contactToGap(p: Draft, id: string): number {
  const m = items(p, 'mates').find((x) => x.id === id)!, s: Obj = { id: unique(`Gap at ${m.name ?? m.id}`, items(p, 'stacks').map((x) => x.id)), direction: 'linear', start: { ref: m.a }, end: { ref: m.b }, limits: { min: 0 } };
  removeMate(p, m);
  (p.stacks ??= []).push(s);
  const model = evaluate(p).model, x = model?.project.stacks?.find((q) => q.id === s.id);
  try { if (x && analyzeStack(model!, x, { samples: 1 }).mean < 0) [s.start, s.end] = [s.end, s.start]; } catch { /* the stack page explains */ }
  return p.stacks.length - 1;
}

export interface Skipped { label: string; path: string; message: string }
export interface Evaluation { issues: Issue[]; model: Model | null; skipped: Skipped[] }
const ITEM = /^project\.(\w+)\[(\d+)\](?:\.(features|patterns|dimensions|datums)\[(\d+)\])?/;

/** Finds the usable part of a draft by leaving out each item that has a problem, then anything that relied on it. */
export function evaluate(draft: Draft): Evaluation {
  const issues = validateProject(draft), p = structuredClone(draft), at = new Map<Obj, string>(), skipped: Skipped[] = [];
  if (!p || typeof p !== 'object') return { issues, model: null, skipped };
  if (typeof p.name !== 'string') p.name = 'Untitled project';
  for (const k of ['parts', 'instances', 'fasteners', 'mates', 'stacks']) items(p, k).forEach((x, i) => {
    at.set(x, `project.${k}[${i}]`);
    for (const j of ['features', 'patterns', 'dimensions', 'datums']) if (x) items(x, j).forEach((y, n) => at.set(y, `project.${k}[${i}].${j}[${n}]`));
  });
  for (let round = 0; round < 50; round++) {
    const found = validateProject(p);
    if (!found.length) return { issues, model: new Model(p as Project), skipped };
    const drop = new Set<Obj>();
    for (const f of found) {
      const m = ITEM.exec(f.path), outer = m && p[m[1]!]?.[Number(m[2])], item = m && (m[3] ? outer?.[m[3]]?.[Number(m[4])] : outer);
      if (!item) return { issues, model: null, skipped };
      if (drop.has(item)) continue;
      drop.add(item);
      const name = item.name || item.id || item.label || 'Unnamed item';
      if (m[3] !== 'datums') skipped.push({ label: m[3] ? `${outer.id || 'Unnamed part'}, ${name}` : name, path: `${at.get(item) ?? ''}${f.path.slice(m[0].length)}`, message: f.message });
    }
    const keep = (o: Obj, k: string) => { if (Array.isArray(o[k])) o[k] = o[k].filter((x: Obj) => !drop.has(x)); };
    for (const k of ['parts', 'instances', 'fasteners', 'mates', 'stacks']) keep(p, k);
    for (const x of items(p, 'parts')) for (const k of ['features', 'patterns', 'dimensions', 'datums']) keep(x, k);
  }
  return { issues, model: null, skipped };
}

/** Full results for the usable part of a draft. Stacks that cannot be traced are listed, not fatal. */
export function results(draft: Draft): { result: ProjectResult | null; skipped: Skipped[] } {
  const { model, skipped } = evaluate(draft);
  if (!model) return { result: null, skipped };
  const edges = buildEdges(model), project = structuredClone(model.project);
  project.stacks = (project.stacks ?? []).filter((s) => {
    try { analyzeStack(model, s, { samples: 1 }, edges); return true; } catch (e) {
      skipped.push({ label: s.name ?? s.id, path: `project.stacks[${items(draft, 'stacks').findIndex((x) => x?.id === s.id)}]`, message: (e as Error).message.replace(/^Stack ".*?": /, '') });
      return false;
    }
  });
  return { result: analyzeProject(project), skipped };
}
