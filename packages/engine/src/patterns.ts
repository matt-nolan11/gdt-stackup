import { toleranceAt, type Model, type Node } from './model.ts';
import type { BoltedMate } from './types.ts';
import { EPS, fromMm, toMm } from './units.ts';

export interface PairResult {
  first: string; second: string;
  /** Position tolerances used, diametral. */
  firstTolerance: number; secondTolerance: number;
  /** Multiplier on the second tolerance: 1 + 2P/D for a tapped or pressed hole without a projected zone. */
  tiltFactor: number;
  used: number; available: number; margin: number; pass: boolean;
  /** Smallest first-pattern hole that passes, all else unchanged. */
  minFirstHole: number;
  /** Smallest second-pattern hole that passes (floating joints). */
  minSecondHole?: number;
  /** Largest tolerance each pattern could have, all else unchanged. Negative: no tolerance would work. */
  maxFirstTolerance: number; maxSecondTolerance: number;
  split: { ratio: number; first: number; second: number };
}
export interface PatternResult {
  id: string; name: string; case: 'floating' | 'fixed'; fastener: string; fastenerMax: number; count: number;
  pairs: PairResult[]; pass: boolean; warnings: string[];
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
  const lower = mate.locatedBy === 'pattern', ratio = mate.splitRatio ?? 0.5;
  const pairs: PairResult[] = [];
  const add = (a: Node, b: Node, tb: number, k: number, extra: number, holeB?: number) => {
    const A = worstHole(model, a, lower), room = A.hole - f.max;
    const available = room + extra, used = A.tol + k * tb, total = available / (ratio + (1 - ratio) * k);
    pairs.push({
      first: a.ref, second: b.ref, firstTolerance: fromMm(A.tol, u), secondTolerance: fromMm(tb, u), tiltFactor: k,
      used: fromMm(used, u), available: fromMm(available, u), margin: fromMm(available - used, u), pass: available - used >= -EPS,
      minFirstHole: fromMm(A.hole - (available - used), u),
      ...(holeB === undefined ? {} : { minSecondHole: fromMm(holeB - (available - used), u) }),
      maxFirstTolerance: fromMm(available - k * tb, u), maxSecondTolerance: fromMm((available - A.tol) / k, u),
      split: { ratio, first: fromMm(ratio * total, u), second: fromMm((1 - ratio) * total, u) },
    });
  };
  if (holder) {
    const p = holder.pattern!, t = toMm(lower ? p.position.lower ?? p.position.tolerance : p.position.tolerance, holder.units);
    let height = 0;
    for (const n of clear) {
      height += toMm(n.pattern!.thickness ?? 0, n.units);
      const zone = p.projected === true ? Infinity : typeof p.projected === 'number' ? toMm(p.projected, holder.units) : 0;
      let k = 1;
      if (zone < height - EPS) {
        // Tilt is limited over the zone actually controlled; a short projected zone counts as no projection.
        k = 1 + (2 * height) / toMm(p.engagement!, holder.units);
        if (zone > 0) warnings.push(`${holder.ref}: projected zone is shorter than the ${fromMm(height, u)} ${u} projection through ${n.ref}, so it was treated as not projected`);
      }
      add(n, holder, t, k, 0);
    }
  } else
    for (let i = 0; i < clear.length; i++)
      for (let j = i + 1; j < clear.length; j++) {
        const B = worstHole(model, clear[j]!, lower);
        add(clear[i]!, clear[j]!, B.tol, 1, B.hole - f.max, B.hole);
      }
  return { id: mate.id, name: mate.name ?? mate.id, case: holder ? 'fixed' : 'floating', fastener: f.name, fastenerMax: fromMm(f.max, u),
    count: nodes[0]!.pattern!.count, pairs, pass: pairs.every((p) => p.pass), warnings };
}
