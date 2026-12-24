import { isInternal, matingBoundary, type Limits, type Model } from './model.ts';
import { labelFor, sourcesFor, type SourceId } from './sources.ts';
import type { FitMate } from './types.ts';
import { EPS, fromMm, toMm } from './units.ts';

export interface FitResult {
  id: string; name: string; internal: string; external: string;
  internalSize: Limits; externalSize: Limits;
  /** Set when the size came from a table, e.g. "20 H7". */
  internalLabel?: string; externalLabel?: string;
  internalSources: SourceId[]; externalSources: SourceId[];
  limits?: { min?: number; max?: number };
  minClearance: number; maxClearance: number;
  type: 'clearance' | 'transition' | 'interference';
  /** Present when either feature carries a position callout. */
  boundary?: { internal: number; external: number; margin: number };
  /** Undefined when nothing was specified to check against. */
  pass?: boolean;
}

/** All results are in project units. */
export function analyzeFit(model: Model, mate: FitMate): FitResult {
  const u = model.project.units, a = model.node(mate.a), b = model.node(mate.b);
  const [i, e] = isInternal(a) ? [a, b] : [b, a];
  const si = model.size(i.ref), se = model.size(e.ref);
  const min = si.min - se.max, max = si.max - se.min;
  const r: FitResult = {
    id: mate.id, name: mate.name ?? mate.id, internal: i.ref, external: e.ref,
    internalSize: { min: fromMm(si.min, u), max: fromMm(si.max, u) }, externalSize: { min: fromMm(se.min, u), max: fromMm(se.max, u) },
    internalSources: sourcesFor(model, i.ref), externalSources: sourcesFor(model, e.ref),
    minClearance: fromMm(min, u), maxClearance: fromMm(max, u),
    type: min >= -EPS ? 'clearance' : max <= EPS ? 'interference' : 'transition',
  };
  const li = labelFor(model, i.ref), le = labelFor(model, e.ref);
  if (li) r.internalLabel = li;
  if (le) r.externalLabel = le;
  if (mate.limits) r.limits = mate.limits;
  const checks: boolean[] = [];
  if (i.feature?.position || e.feature?.position) {
    const bi = matingBoundary(si, true, i.feature?.position, i.units), be = matingBoundary(se, false, e.feature?.position, e.units);
    r.boundary = { internal: fromMm(bi, u), external: fromMm(be, u), margin: fromMm(bi - be, u) };
    // An intended interference fit is judged on its limits, not on virtual condition.
    if (!(mate.limits?.min !== undefined && mate.limits.min < 0)) checks.push(bi - be >= -EPS);
  }
  if (mate.limits?.min !== undefined) checks.push(min >= toMm(mate.limits.min, u) - EPS);
  if (mate.limits?.max !== undefined) checks.push(max <= toMm(mate.limits.max, u) + EPS);
  if (checks.length) r.pass = checks.every(Boolean);
  return r;
}
