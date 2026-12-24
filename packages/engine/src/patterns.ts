import { toleranceAt, type Model, type Node } from './model.ts';
import { fastenerSources, labelFor, sourcesFor, type SourceId } from './sources.ts';
import type { BoltedMate } from './types.ts';
import { EPS, fromMm, toMm } from './units.ts';

export interface PairResult {
  first: string; second: string;
  /** Governing hole sizes. A tapped or pressed pattern has none. */
  firstHole: number; secondHole?: number;
  firstLabel?: string; secondLabel?: string;
  firstSources: SourceId[]; secondSources: SourceId[];
  /** Position tolerances used, diametral. */
  firstTolerance: number; secondTolerance: number;
  /** Multiplier on the second tolerance: 1 + 2P/D for a tapped or pressed hole without a projected zone. */
  tiltFactor: number;
  /** Set when tilt applies: P and D in the factor. */
  projection?: number; engagement?: number;
  used: number; available: number; margin: number; pass: boolean;
  /** Floating joints: room each part has by itself, H - F - T. */
  ownMargins?: [first: number, second: number];
  /** Smallest first-pattern hole that passes, all else unchanged. */
  minFirstHole: number;
  /** Smallest second-pattern hole that passes (floating joints). */
  minSecondHole?: number;
  /** Largest tolerance each pattern could have, all else unchanged. Negative: no tolerance would work. */
  maxFirstTolerance: number; maxSecondTolerance: number;
  split: { ratio: number; first: number; second: number };
}
export interface PatternResult {
  id: string; name: string; case: 'floating' | 'fixed'; fastener: string; fastenerMax: number; fastenerSources: SourceId[]; count: number;
  pairs: PairResult[]; pass: boolean;
  /** True when each part is judged alone (floating joints only). */
  eachPart: boolean;
  /** True when the joint passes only because one part uses another's clearance. */
  sharesClearance: boolean;
  warnings: string[];
}

export const isFixed = (n: Node): boolean => !!n.pattern && n.pattern.kind !== 'clearance';

/** Governing fit tolerance and hole at the hole size that leaves the least room. mm. */
function worstHole(model: Model, n: Node, lower: boolean): { hole: number; tol: number } {
  const p = n.pattern!, base = toMm(lower ? p.position.lower ?? p.position.tolerance : p.position.tolerance, n.units);
  const lim = model.size(n.ref);
  const at = [lim.min, lim.max].map((hole) => ({ hole, tol: toleranceAt(base, p.position.modifier, true, lim, hole) }));
  return at[0]!.hole - at[0]!.tol <= at[1]!.hole - at[1]!.tol + EPS ? at[0]! : at[1]!;
}

/** Fastener assembly check for every pair of parts in the joint. Results are in project units. */
export function analyzePattern(model: Model, mate: BoltedMate): PatternResult {
  const u = model.project.units, f = model.fastener(mate.fastener), warnings: string[] = [];
  const nodes = mate.patterns.map((r) => model.node(r)), holders = nodes.filter(isFixed);
  if (holders.length > 1) throw new Error(`Joint "${mate.id}" has more than one tapped or pressed pattern`);
  const holder = holders[0], clear = nodes.filter((n) => !isFixed(n));
  const eachPart = !holder && mate.checkEachPart === true;
  const lower = mate.locatedBy === 'pattern', ratio = mate.splitRatio ?? 0.5;
  const pairs: PairResult[] = [];
  const add = (a: Node, b: Node, tb: number, k: number, extra: number, holeB?: number, tilt?: { projection: number; engagement: number }) => {
    const A = worstHole(model, a, lower), room = A.hole - f.max;
    const available = room + extra, used = A.tol + k * tb, total = available / (ratio + (1 - ratio) * k);
    const own = holeB === undefined ? undefined : [room - A.tol, extra - tb] as const, alone = eachPart ? own : undefined;
    pairs.push({
      first: a.ref, second: b.ref, firstHole: fromMm(A.hole, u), ...(holeB === undefined ? {} : { secondHole: fromMm(holeB, u) }),
      ...(labelFor(model, a.ref) ? { firstLabel: labelFor(model, a.ref)! } : {}), ...(labelFor(model, b.ref) ? { secondLabel: labelFor(model, b.ref)! } : {}),
      firstSources: sourcesFor(model, a.ref), secondSources: sourcesFor(model, b.ref), ...tilt,
      firstTolerance: fromMm(A.tol, u), secondTolerance: fromMm(tb, u), tiltFactor: k,
      used: fromMm(used, u), available: fromMm(available, u), margin: fromMm(available - used, u), pass: available - used >= -EPS && (!alone || Math.min(...alone) >= -EPS),
      ...(own ? { ownMargins: [fromMm(own[0], u), fromMm(own[1], u)] as [number, number] } : {}),
      minFirstHole: fromMm(A.hole - (alone ? alone[0] : available - used), u),
      ...(holeB === undefined ? {} : { minSecondHole: fromMm(holeB - (alone ? alone[1] : available - used), u) }),
      maxFirstTolerance: fromMm(alone ? room : available - k * tb, u), maxSecondTolerance: fromMm(alone ? extra : (available - A.tol) / k, u),
      split: { ratio, first: fromMm(ratio * total, u), second: fromMm((1 - ratio) * total, u) },
    });
  };
  if (holder) {
    const p = holder.pattern!, t = toMm(lower ? p.position.lower ?? p.position.tolerance : p.position.tolerance, holder.units);
    let height = 0;
    for (const n of clear) {
      height += toMm(n.pattern!.thickness ?? 0, n.units);
      const zone = p.projected === true ? Infinity : typeof p.projected === 'number' ? toMm(p.projected, holder.units) : 0;
      let k = 1, tilt;
      if (zone < height - EPS) {
        // Tilt is limited over the zone actually controlled; a short projected zone counts as no projection.
        const engagement = toMm(p.engagement!, holder.units);
        k = 1 + (2 * height) / engagement;
        tilt = { projection: fromMm(height, u), engagement: fromMm(engagement, u) };
        if (zone > 0) warnings.push(`${holder.ref}: projected zone is shorter than the ${fromMm(height, u)} ${u} projection through ${n.ref}, so it was treated as not projected`);
      }
      add(n, holder, t, k, 0, undefined, tilt);
    }
  } else
    for (let i = 0; i < clear.length; i++)
      for (let j = i + 1; j < clear.length; j++) {
        const B = worstHole(model, clear[j]!, lower);
        add(clear[i]!, clear[j]!, B.tol, 1, B.hole - f.max, B.hole);
      }
  let shares = false;
  if (!holder && pairs.every((p) => p.margin >= -EPS))
    for (const n of clear) {
      const w = worstHole(model, n, lower);
      if (w.tol <= w.hole - f.max + EPS) continue;
      shares = !eachPart;
      warnings.push(eachPart ? `${n.ref} needs more than its own clearance. The parts would assemble by sharing clearance, but this joint is set to check each part alone`
        : `${n.ref} uses more than its own clearance. It passes by sharing the other part's; the Y14.5 formula H = F + T, applied to each part, would not pass it`);
    }
  return { id: mate.id, name: mate.name ?? mate.id, case: holder ? 'fixed' : 'floating', fastener: f.name, fastenerMax: fromMm(f.max, u), fastenerSources: fastenerSources(model, mate.fastener),
    count: nodes[0]!.pattern!.count, pairs, pass: pairs.every((p) => p.pass), eachPart, sharesClearance: shares, warnings };
}
