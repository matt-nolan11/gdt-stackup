import { findFastener } from './fasteners.ts';
import { Model, resolveSize } from './model.ts';
import { mateTypes } from './stack.ts';
import type { Project, SizeSpec, Units } from './types.ts';

export interface Issue { path: string; message: string }
type Obj = Record<string, any>;

const KEYS: Record<string, string[]> = {
  project: ['$schema', 'schemaVersion', 'name', 'units', 'standard', 'parts', 'instances', 'fasteners', 'mates', 'stacks'],
  part: ['id', 'name', 'number', 'revision', 'units', 'datums', 'features', 'patterns', 'dimensions'],
  feature: ['id', 'name', 'kind', 'units', 'size', 'position'],
  pattern: ['id', 'name', 'kind', 'units', 'count', 'layout', 'size', 'position', 'thickness', 'engagement', 'projected'],
  linear: ['id', 'name', 'type', 'units', 'from', 'to', 'nominal', 'upper', 'lower', 'basic', 'profile', 'positionOf', 'datumShift'],
  coaxial: ['id', 'name', 'type', 'units', 'from', 'to', 'control', 'tolerance', 'modifier', 'datumShift'],
  position: ['tolerance', 'modifier', 'lower'],
  instance: ['id', 'part'], fastener: ['id', 'name', 'units', 'size'],
  contact: ['id', 'name', 'type', 'a', 'b'], fit: ['id', 'name', 'type', 'a', 'b', 'float', 'limits'],
  bolted: ['id', 'name', 'type', 'fastener', 'patterns', 'locatedBy', 'float', 'checkEachPart', 'splitRatio'],
  stack: ['id', 'name', 'direction', 'start', 'end', 'path', 'limits', 'distributions', 'rssFactor'],
};

/** Names double as ids. The excluded characters separate the parts of a reference. */
export const ID_RULE = 'must be a name without . : ~ / or | and without spaces at the ends';
export const validId = (v: unknown): v is string => typeof v === 'string' && v !== '' && v === v.trim() && !/[.:~/|\u0000-\u001f]/.test(v);

/** Returns every problem found, or an empty list. */
export function validateProject(input: unknown): Issue[] {
  const issues: Issue[] = [];
  const bad = (path: string, message: string) => void issues.push({ path, message });
  const missing = (v: unknown, otherwise: string) => (v === undefined || v === '' || v === null ? 'is required' : otherwise);
  const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
  const num = (o: Obj, k: string, path: string, opt: { required?: boolean; min?: number; above?: number } = {}) => {
    const v = o[k];
    if (v === undefined || v === null) { if (opt.required || v === null) bad(`${path}.${k}`, 'is required'); return; }
    if (typeof v !== 'number' || !Number.isFinite(v)) bad(`${path}.${k}`, 'must be a number');
    else if (opt.above !== undefined && v <= opt.above) bad(`${path}.${k}`, `must be greater than ${opt.above}`);
    else if (opt.min !== undefined && v < opt.min) bad(`${path}.${k}`, `must be at least ${opt.min}`);
  };
  const one = (o: Obj, k: string, path: string, allowed: unknown[], required = true) => {
    if (o[k] === undefined && required) bad(`${path}.${k}`, 'is required');
    else if (o[k] !== undefined && !allowed.includes(o[k])) bad(`${path}.${k}`, `must be one of ${allowed.join(', ')}`);
  };
  const keys = (o: Obj, kind: string, path: string) => { for (const k of Object.keys(o)) if (!KEYS[kind]!.includes(k)) bad(`${path}.${k}`, 'is not a known field'); };
  const list = (o: Obj, k: string, path: string, required = false): [Obj, string][] => {
    if (o[k] === undefined) { if (required) bad(`${path}.${k}`, 'is required'); return []; }
    if (!Array.isArray(o[k])) { bad(`${path}.${k}`, 'must be a list'); return []; }
    return o[k].flatMap((v: unknown, i: number): [Obj, string][] => (isObj(v) ? [[v, `${path}.${k}[${i}]`]] : (bad(`${path}.${k}[${i}]`, 'must be an object'), [])));
  };
  const ids = (items: [Obj, string][], seen = new Set<string>()) => {
    for (const [o, p] of items) {
      if (!validId(o.id)) bad(`${p}.id`, ID_RULE);
      else if (seen.has(o.id)) bad(`${p}.id`, `"${o.id}" is already used`);
      else seen.add(o.id);
    }
    return seen;
  };
  const unitsOf = (o: Obj, fallback: Units): Units => (o.units === 'in' || o.units === 'mm' ? o.units : fallback);
  const size = (v: unknown, units: Units, internal: boolean, path: string) => {
    if (!isObj(v)) return bad(path, 'is required');
    const shape = Object.keys(v).sort().join();
    if (!['max,min', 'lower,nominal,upper', 'class,nominal', 'clearanceFor', 'clearanceFor,fit'].includes(shape)) return bad(path, 'must be {min, max}, {nominal, upper, lower}, {nominal, class} or {clearanceFor, fit}');
    const before = issues.length;
    for (const k of ['min', 'max', 'nominal', 'upper', 'lower']) if (k in v) num(v, k, path, { required: true });
    if ('fit' in v) one(v, 'fit', path, ['close', 'normal', 'loose']);
    for (const k of ['class', 'clearanceFor']) if (k in v && (typeof v[k] !== 'string' || !v[k])) bad(`${path}.${k}`, v[k] ? 'must be text' : 'is required');
    if (issues.length === before) try { resolveSize(v as SizeSpec, units, internal); } catch (e) { bad(path, (e as Error).message); }
  };
  const position = (v: unknown, path: string, required: boolean) => {
    if (v === undefined && !required) return;
    if (!isObj(v)) return bad(path, 'is required');
    keys(v, 'position', path);
    num(v, 'tolerance', path, { required: true, min: 0 }); num(v, 'lower', path, { min: 0 });
    one(v, 'modifier', path, ['RFS', 'MMC', 'LMC'], false);
    if (v.lower > v.tolerance) bad(`${path}.lower`, 'must not exceed the upper segment');
  };
  const range = (o: Obj, path: string) => {
    if (o.limits === undefined) return;
    if (!isObj(o.limits)) return bad(`${path}.limits`, 'must be an object');
    for (const k of Object.keys(o.limits)) if (k !== 'min' && k !== 'max') bad(`${path}.limits.${k}`, 'is not a known field');
    num(o.limits, 'min', `${path}.limits`); num(o.limits, 'max', `${path}.limits`);
    if (o.limits.min > o.limits.max) bad(`${path}.limits`, 'min must not exceed max');
  };
  const float = (o: Obj, path: string) => {
    const f = o.float;
    if (!(f === undefined || f === 'free' || f === 'centered' || (isObj(f) && (f.biased === 1 || f.biased === -1)))) bad(`${path}.float`, 'must be "free", "centered" or {"biased": 1 or -1}');
  };

  if (!isObj(input)) return [{ path: 'project', message: 'must be a JSON object' }];
  const p = input;
  keys(p, 'project', 'project');
  if (p.schemaVersion !== 1) bad('project.schemaVersion', 'must be 1');
  if (typeof p.name !== 'string') bad('project.name', 'is required');
  one(p, 'units', 'project', ['mm', 'in']);
  const parts = list(p, 'parts', 'project', true);
  ids(parts);
  for (const [part, path] of parts) {
    keys(part, 'part', path);
    one(part, 'units', path, ['mm', 'in'], false);
    const units: Units = (part.units ?? p.units) === 'in' ? 'in' : 'mm';
    const features = list(part, 'features', path, true), patterns = list(part, 'patterns', path);
    const names = ids([...features, ...patterns]), pats = new Set(patterns.map(([x]) => x.id));
    for (const [f, fp] of features) {
      keys(f, 'feature', fp);
      one(f, 'units', fp, ['mm', 'in'], false);
      one(f, 'kind', fp, ['hole', 'pin', 'slot', 'tab', 'plane']);
      if (f.kind !== 'plane') size(f.size, unitsOf(f, units), f.kind === 'hole' || f.kind === 'slot', `${fp}.size`);
      else if (f.size !== undefined) bad(`${fp}.size`, 'does not apply to a plane');
      position(f.position, `${fp}.position`, false);
      if (f.position?.lower !== undefined) bad(`${fp}.position.lower`, 'applies to patterns only');
    }
    for (const [t, tp] of patterns) {
      keys(t, 'pattern', tp);
      one(t, 'units', tp, ['mm', 'in'], false);
      one(t, 'kind', tp, ['clearance', 'tapped', 'pressed']);
      num(t, 'count', tp, { required: true, min: 1 });
      if (t.count % 1) bad(`${tp}.count`, 'must be a whole number');
      if (Array.isArray(t.layout) && t.layout.length !== t.count) bad(`${tp}.layout`, 'must have one point per hole');
      position(t.position, `${tp}.position`, true);
      num(t, 'thickness', tp, { above: 0 }); num(t, 'engagement', tp, { above: 0 });
      if (t.kind === 'clearance') size(t.size, unitsOf(t, units), true, `${tp}.size`);
      else {
        if (t.size !== undefined) bad(`${tp}.size`, 'applies to clearance patterns only; the fastener sets the size here');
        if (t.projected !== undefined && typeof t.projected !== 'boolean') num(t, 'projected', tp, { above: 0 });
        if (t.projected !== true && t.engagement === undefined) bad(`${tp}.engagement`, 'is required unless "projected" is true');
      }
    }
    for (const [d, dp] of list(part, 'datums', path)) if (!names.has(d.feature)) bad(`${dp}.feature`, `unknown feature "${d.feature}"`);
    const dims = list(part, 'dimensions', path);
    ids(dims);
    for (const [d, dp] of dims) {
      one(d, 'type', dp, ['linear', 'coaxial']);
      if (d.type !== 'linear' && d.type !== 'coaxial') continue;
      keys(d, d.type, dp);
      one(d, 'units', dp, ['mm', 'in'], false);
      for (const k of ['from', 'to']) if (!names.has(d[k])) bad(`${dp}.${k}`, missing(d[k], `unknown feature "${d[k]}"`));
      if (d.from && d.from === d.to) bad(dp, 'must join two different features');
      const kind = (id: string) => features.find(([f]) => f.id === id)?.[0];
      if (d.datumShift !== undefined) {
        const s = d.datumShift;
        if (!isObj(s) || !kind(s.feature)?.size) bad(`${dp}.datumShift.feature`, 'must name a feature with a size');
        else num(s, 'boundary', `${dp}.datumShift`, { required: true, above: 0 });
      }
      if (d.type === 'linear') {
        num(d, 'nominal', dp, { required: true });
        for (const k of ['upper', 'lower']) num(d, k, dp);
        num(d, 'profile', dp, { min: 0 });
        one(d, 'positionOf', dp, ['from', 'to'], false);
        const pm = d.upper !== undefined || d.lower !== undefined;
        if (pm && (d.upper === undefined || d.lower === undefined)) bad(dp, 'needs both upper and lower');
        if (d.upper < d.lower) bad(dp, 'upper must not be below lower');
        if (pm && (d.basic || d.profile !== undefined)) bad(dp, 'use either upper and lower, or a basic dimension with profile or position');
        if (!pm && !d.basic) bad(dp, 'needs upper and lower, or "basic": true');
        if (d.positionOf && !kind(d[d.positionOf])?.position) bad(`${dp}.positionOf`, pats.has(d[d.positionOf]) ? 'is not needed for a pattern; its bolted mate adds position' : 'that feature has no position callout');
      } else {
        one(d, 'control', dp, ['position', 'runout', 'play']);
        num(d, 'tolerance', dp, { min: 0 });
        one(d, 'modifier', dp, ['RFS', 'MMC', 'LMC'], false);
        for (const k of ['from', 'to']) if (kind(d[k]) && !['hole', 'pin'].includes(kind(d[k])!.kind)) bad(`${dp}.${k}`, 'must be a hole or pin');
        if (d.modifier !== undefined && (d.control !== 'position' || d.tolerance === undefined)) bad(`${dp}.modifier`, 'needs control "position" with its own tolerance');
        if (d.tolerance === undefined && !(d.control === 'position' && kind(d.to)?.position)) bad(`${dp}.tolerance`, 'is required');
      }
    }
  }
  const instances = list(p, 'instances', 'project'), partIds = new Set(parts.map(([x]) => x.id));
  const listed = new Set(instances.map(([x]) => x.part));
  ids(instances, new Set([...partIds].filter((id) => !listed.has(id))));
  for (const [i, ip] of instances) { keys(i, 'instance', ip); if (!partIds.has(i.part)) bad(`${ip}.part`, `unknown part "${i.part}"`); }
  const fasteners = list(p, 'fasteners', 'project');
  ids(fasteners);
  for (const [f, fp] of fasteners) { keys(f, 'fastener', fp); one(f, 'units', fp, ['mm', 'in'], false); size(f.size, (f.units ?? p.units) === 'in' ? 'in' : 'mm', false, `${fp}.size`); }
  const mates = list(p, 'mates', 'project'), stacks = list(p, 'stacks', 'project');
  ids(mates); ids(stacks);
  if (issues.length) return issues; // references below need a sound model

  const model = new Model(p as Project), node = (ref: unknown) => model.nodes.get(ref as string);
  for (const [m, mp] of mates) {
    one(m, 'type', mp, mateTypes());
    if (!['contact', 'fit', 'bolted'].includes(m.type)) continue;
    keys(m, m.type, mp);
    if (m.type !== 'bolted') {
      const [a, b] = [node(m.a), node(m.b)];
      for (const [k, n] of [['a', a], ['b', b]] as const) if (!n?.feature) bad(`${mp}.${k}`, missing(m[k], `unknown feature "${m[k]}" (expected instance.feature)`));
      if (!a?.feature || !b?.feature) continue;
      if (a.instance === b.instance) bad(mp, 'must join two different parts');
      const pair = [a.feature.kind, b.feature.kind].sort().join();
      if (m.type === 'contact' && pair !== 'plane,plane') bad(mp, 'contact joins two planes');
      if (m.type === 'fit') {
        if (pair !== 'hole,pin' && pair !== 'slot,tab') bad(mp, 'fit joins a hole and a pin, or a slot and a tab');
        range(m, mp); float(m, mp);
      }
      continue;
    }
    float(m, mp); num(m, 'splitRatio', mp, { min: 0 });
    if (m.splitRatio > 1) bad(`${mp}.splitRatio`, 'must be between 0 and 1');
    one(m, 'locatedBy', mp, ['pattern', 'datums'], false);
    if (typeof m.fastener !== 'string' || !(fasteners.some(([f]) => f.id === m.fastener) || findFastener(m.fastener))) bad(`${mp}.fastener`, missing(m.fastener, `unknown fastener "${m.fastener}"`));
    if (m.checkEachPart !== undefined && typeof m.checkEachPart !== 'boolean') bad(`${mp}.checkEachPart`, 'must be true or false');
    if (!Array.isArray(m.patterns) || m.patterns.length < 2) { bad(`${mp}.patterns`, 'needs at least two patterns'); continue; }
    const found: (Obj | undefined)[] = m.patterns.map((r: string) => node(r)?.pattern);
    m.patterns.forEach((r: string, i: number) => { if (!found[i]) bad(`${mp}.patterns[${i}]`, missing(r, `unknown pattern "${r}" (expected instance.pattern)`)); });
    const all = found.filter((x) => x !== undefined);
    if (all.length < found.length) continue;
    if (new Set(m.patterns.map((r: string) => node(r)!.instance)).size < m.patterns.length) bad(`${mp}.patterns`, 'must be on different parts');
    if (new Set(all.map((x) => x.count)).size > 1) bad(`${mp}.patterns`, 'must have the same number of holes');
    const held = all.filter((x) => x.kind !== 'clearance');
    if (held.length > 1) bad(`${mp}.patterns`, 'can include only one tapped or pressed pattern');
    if (held.length === 1 && held[0]!.projected !== true) all.forEach((x, i) => {
      if (x.kind === 'clearance' && x.thickness === undefined) bad(`${mp}.patterns[${i}]`, 'needs a thickness, because the tapped or pressed holes have no full projected zone');
    });
  }
  for (const [s, sp] of stacks) {
    keys(s, 'stack', sp); range(s, sp);
    one(s, 'direction', sp, ['linear', 'radial']);
    num(s, 'rssFactor', sp, { min: 1 });
    for (const k of ['start', 'end']) {
      const e = s[k], n = node(e?.ref);
      if (!n) { bad(`${sp}.${k}.ref`, missing(e?.ref, `unknown feature "${e?.ref}" (expected instance.feature)`)); continue; }
      if (s.direction === 'radial' && n.feature && !['hole', 'pin'].includes(n.feature.kind)) bad(`${sp}.${k}.ref`, 'must be a hole or pin in a radial stack');
      one(e, 'side', `${sp}.${k}`, ['+', '-', 'center'], false);
      if (e.side && e.side !== 'center' && !n.feature?.size) bad(`${sp}.${k}.side`, 'needs a feature with a size');
    }
    if (s.path !== undefined && !(Array.isArray(s.path) && s.path.every((x: unknown) => typeof x === 'string'))) bad(`${sp}.path`, 'must be a list of ids');
    for (const [k, v] of Object.entries(s.distributions ?? {})) if (v !== 'normal' && v !== 'uniform') bad(`${sp}.distributions.${k}`, 'must be normal or uniform');
  }
  return issues;
}

export class ProjectError extends Error {
  readonly issues: Issue[];
  constructor(issues: Issue[]) { super(issues.map((i) => `${i.path} ${i.message}`).join('\n')); this.name = 'ProjectError'; this.issues = issues; }
}
