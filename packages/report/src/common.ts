import { SOURCES, type ProjectResult, type SourceId } from '@gdt-stackup/engine';
export interface ReportOptions { /** Shown on the report. */ date?: Date }
export const digits = (r: ProjectResult) => (r.units === 'mm' ? 4 : 5);
/** Reference numbers in the order the report lists them. */
export const refs = (r: ProjectResult) => (ids: SourceId[]): string => ids.map((id) => r.sources.indexOf(id) + 1).filter((n) => n > 0).map((n) => `[${n}]`).join(' ');
export const usedSources = (r: ProjectResult) => r.sources.map((id) => SOURCES[id]);
export const verdict = (p: boolean | undefined) => (p === undefined ? '' : p ? 'PASS' : 'FAIL');
/** A floating joint can pass only because its parts share clearance; that is worth seeing. */
export const jointVerdict = (p: { pass: boolean; sharesClearance: boolean }) => (!p.pass ? 'FAIL' : p.sharesClearance ? 'PASS, SHARED' : 'PASS');
export const day = (o: ReportOptions) => { const d = o.date ?? new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
