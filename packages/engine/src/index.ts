import { analyzeFit, type FitResult } from './fits.ts';
import { Model } from './model.ts';
import { analyzePattern, type PatternResult } from './patterns.ts';
import { projectSources, type SourceId } from './sources.ts';
import { analyzeStack, buildEdges, type StackOptions, type StackResult } from './stack.ts';
import type { Project, Units } from './types.ts';
import { ProjectError, validateProject } from './validate.ts';

export interface ProjectResult { name: string; units: Units; standard: string; fits: FitResult[]; patterns: PatternResult[]; stacks: StackResult[];
  /** Ids into SOURCES for every published table or formula used. */
  sources: SourceId[] }

/** Validates a project and throws a ProjectError listing every problem. */
export function loadProject(input: unknown): Model {
  const issues = validateProject(input);
  if (issues.length) throw new ProjectError(issues);
  return new Model(input as Project);
}

/** Runs every fit, bolt pattern and stack. Lengths come back in project units. */
export function analyzeProject(input: unknown, options: StackOptions = {}): ProjectResult {
  const model = loadProject(input), p = model.project, mates = p.mates ?? [], edges = buildEdges(model);
  return {
    name: p.name, units: p.units, standard: p.standard ?? 'ASME Y14.5-2018',
    fits: mates.flatMap((m) => (m.type === 'fit' ? [analyzeFit(model, m)] : [])),
    patterns: mates.flatMap((m) => (m.type === 'bolted' ? [analyzePattern(model, m)] : [])),
    stacks: (p.stacks ?? []).map((s) => analyzeStack(model, s, options, edges)),
    sources: projectSources(model),
  };
}

export * from './types.ts';
export * from './fits.ts';
export * from './patterns.ts';
export * from './sources.ts';
export * from './stack.ts';
export * from './validate.ts';
export { Model, resolveSize, matingBoundary, toleranceAt, type Limits } from './model.ts';
export { b41Classes, b41Deviations } from './b41.ts';
export { isoDeviations, itGrade } from './iso286.ts';
export { clearanceHole, findFastener, listFasteners, type FastenerSize } from './fasteners.ts';
export { fromMm, toMm } from './units.ts';
