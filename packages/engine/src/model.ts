import { clearanceHole, findFastener } from './fasteners.ts';
import { b41Deviations, isB41 } from './b41.ts';
import { isoDeviations } from './iso286.ts';
import type { CoaxialControl, Dimension, Feature, Instance, LinearDimension, Modifier, Part, Pattern, PositionCallout, Project, SizeSpec, Units } from './types.ts';
import { fromMm, toMm } from './units.ts';

/** Size limits in mm. */
export interface Limits { min: number; max: number }

export function resolveSize(spec: SizeSpec, units: Units, internal: boolean): Limits {
  let r: Limits;
  if ('clearanceFor' in spec) r = clearanceHole(spec.clearanceFor, spec.fit);
  else if ('class' in spec) {
    const n = toMm(spec.nominal, units);
    const inch = isB41(spec.class) ? b41Deviations(fromMm(n, 'in'), spec.class, internal) : undefined;
    const d = inch ? { upper: toMm(inch.upper, 'in'), lower: toMm(inch.lower, 'in') } : isoDeviations(n, spec.class);
    r = { min: n + d.lower, max: n + d.upper };
  } else if ('nominal' in spec) r = { min: toMm(spec.nominal + spec.lower, units), max: toMm(spec.nominal + spec.upper, units) };
  else r = { min: toMm(spec.min, units), max: toMm(spec.max, units) };
  if (!(r.min > 0 && r.max >= r.min)) throw new Error(`Size limits must be positive with max >= min; got ${r.min} to ${r.max} mm`);
  return r;
}

export interface Node { ref: string; instance: string; part: Part; units: Units; feature?: Feature; pattern?: Pattern }

export class Model {
  readonly project: Project;
  readonly instances: Instance[];
  readonly nodes = new Map<string, Node>();
  private parts = new Map<string, Part>();

  constructor(project: Project) {
    this.project = project;
    for (const p of project.parts) this.parts.set(p.id, p);
    const listed = project.instances ?? [];
    const used = new Set(listed.map((i) => i.part));
    this.instances = [...project.parts.filter((p) => !used.has(p.id)).map((p) => ({ id: p.id, part: p.id })), ...listed];
    for (const inst of this.instances) {
      const part = this.partOf(inst), units = part.units ?? project.units;
      for (const feature of part.features) this.nodes.set(`${inst.id}.${feature.id}`, { ref: `${inst.id}.${feature.id}`, instance: inst.id, part, units: feature.units ?? units, feature });
      for (const pattern of part.patterns ?? []) this.nodes.set(`${inst.id}.${pattern.id}`, { ref: `${inst.id}.${pattern.id}`, instance: inst.id, part, units: pattern.units ?? units, pattern });
    }
  }

  partOf(inst: Instance): Part {
    const p = this.parts.get(inst.part);
    if (!p) throw new Error(`Instance "${inst.id}" uses unknown part "${inst.part}"`);
    return p;
  }
  node(ref: string): Node {
    const n = this.nodes.get(ref);
    if (!n) throw new Error(`Unknown feature or pattern "${ref}" (expected instance.feature)`);
    return n;
  }
  size(ref: string): Limits {
    const n = this.node(ref), spec = n.feature?.size ?? n.pattern?.size;
    if (!spec) throw new Error(`"${ref}" has no size`);
    return resolveSize(spec, n.units, isInternal(n));
  }
  fastener(id: string): Limits & { name: string } {
    const own = this.project.fasteners?.find((f) => f.id === id);
    if (own) return { ...resolveSize(own.size, own.units ?? this.project.units, false), name: own.name ?? own.id };
    const f = findFastener(id);
    if (!f) throw new Error(`Unknown fastener "${id}"`);
    return { min: toMm(f.min, f.units), max: toMm(f.max, f.units), name: f.designation };
  }
  dimensions(): { id: string; instance: string; units: Units; dim: Dimension; from: string; to: string }[] {
    return this.instances.flatMap((inst) => {
      const part = this.partOf(inst);
      return (part.dimensions ?? []).map((dim: LinearDimension | CoaxialControl) => ({
        id: `${inst.id}.${dim.id}`, instance: inst.id, units: dim.units ?? part.units ?? this.project.units, dim,
        from: `${inst.id}.${dim.from}`, to: `${inst.id}.${dim.to}`,
      }));
    });
  }
}

export const isInternal = (n: Node): boolean => !!n.pattern || n.feature?.kind === 'hole' || n.feature?.kind === 'slot';

/** Position zone at an actual size, including bonus. All in mm. */
export function toleranceAt(base: number, modifier: Modifier | undefined, internal: boolean, limits: Limits, size: number): number {
  if (!modifier || modifier === 'RFS') return base;
  const departure = internal === (modifier === 'MMC') ? size - limits.min : limits.max - size;
  return base + departure;
}

/** Worst-case mating boundary in mm. Equals virtual condition for a callout at MMC. */
export function matingBoundary(limits: Limits, internal: boolean, callout: PositionCallout | undefined, units: Units): number {
  if (!callout) return internal ? limits.min : limits.max;
  const t = toMm(callout.tolerance, units);
  const at = [limits.min, limits.max].map((s) => (internal ? -1 : 1) * toleranceAt(t, callout.modifier, internal, limits, s) + s);
  return internal ? Math.min(...at) : Math.max(...at);
}
