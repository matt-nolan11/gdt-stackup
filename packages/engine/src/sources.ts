import type { Model } from './model.ts';
import type { SizeSpec } from './types.ts';
import { findFastener } from './fasteners.ts';
import { isB41 } from './b41.ts';

/**
 * The one list of external references. The README, the app and the exported reports are all built from it.
 * After editing, run `npm run readme` to refresh the README table.
 */
export interface SourceLink { label: string; url: string }
export interface Source {
  id: string;
  /** The governing standard. */
  standard: string;
  /** What this project takes from it. */
  provides: string;
  /** Pages the values were taken from or checked against. */
  links: SourceLink[];
  /** How far the check went, including anything that did not agree. */
  checked: string;
}

const list = <T extends string>(s: Record<T, Omit<Source, 'id'>>): Record<T, Source> =>
  Object.fromEntries(Object.entries(s).map(([id, v]) => [id, { id, ...(v as Omit<Source, 'id'>) }])) as Record<T, Source>;

export const SOURCES = list({
  iso286: {
    standard: 'ISO 286-1, ISO 286-2',
    provides: 'Limits for metric classes such as H7 and g6, and the H12, H13 and H14 widths used for clearance holes',
    links: [
      { label: 'Simply Bearings, ISO limits and fits', url: 'https://simplybearings.co.uk/shop/Info-Pages-ISO-Limits/c4746_4779/index.html' },
      { label: 'standards-mcp-server, open-source ISO 286 tables', url: 'https://github.com/ottonic/standards-mcp-server' },
      { label: 'Wikipedia, IT grade', url: 'https://en.wikipedia.org/wiki/IT_Grade' },
    ],
    checked: '18 classes from 3 to 40 mm match the first page, except K6 at 6 to 10 mm: the page shows -6 for the lower limit, which conflicts with its own tolerance width, so -7 is used. IT grades 5 to 14 and shaft letters d to n match the open-source tables up to 500 mm.',
  },
  b41: {
    standard: 'ANSI B4.1-1967',
    provides: 'Limits for inch fit classes RC, LC, LT, LN and FN',
    links: [
      { label: 'spec-bench-open, open-source B4.1 tables', url: 'https://github.com/JonathanS1212/spec-bench-open' },
      { label: 'Metalabout, RC3 table', url: 'https://www.metalabout.net/ansi-fit-calculator' },
      { label: 'MechCodex, limits at 1 in', url: 'https://mechcodex.com/reference/ansi-standard-fits' },
      { label: 'King Saud University, B4.1 table scan', url: 'https://faculty.ksu.edu.sa/sites/default/files/1_-_lt5_ansi_b4_1_fit.pdf' },
    ],
    checked: 'Values come from the first source. RC3 matches a second table at every size, and RC3, RC5, RC6, RC8 and RC9 match at 1 in. Other classes passed consistency checks only. Ten size cells were not legible and give an error.',
  },
  iso273: {
    standard: 'ISO 273',
    provides: 'Metric clearance hole diameters',
    links: [
      { label: 'IS 1821:1987, identical to ISO 273', url: 'https://law.resource.org/pub/in/bis/S01/is.1821.1987.pdf' },
      { label: 'Albany County Fasteners, clearance hole chart', url: 'https://www.albanycountyfasteners.com/media/6b/b8/g0/1764944339/clearance-hole-chart.pdf' },
    ],
    checked: 'M4 to M12 match the fastener chart. The scan of the standard is only partly legible, so other sizes are less certain.',
  },
  b1828: {
    standard: 'ASME B18.2.8',
    provides: 'Inch clearance hole diameters',
    links: [
      { label: 'MechaniCalc, fastener size tables', url: 'https://mechanicalc.com/reference/fastener-size-tables' },
      { label: 'J & E Supply, bolt clearance hole chart', url: 'https://www.jandesupply.com/reference-clearance-holes.php' },
      { label: 'Grokipedia, ASME B18.2.8 sample limits', url: 'https://grokipedia.com/page/ASME_B1828' },
    ],
    checked: 'Every minimum matches the first table. Maximums are the minimum plus H12, H13 or H14; against the published samples they agree within 0.005 in.',
  },
  iso965: {
    standard: 'ISO 965',
    provides: 'Metric thread major diameters, tolerance class 6g',
    links: [{ label: 'Wikipedia, ISO 965', url: 'https://en.wikipedia.org/wiki/ISO_965' }],
    checked: 'Every coarse size from M1.6 to M30 matches, as do the 11 fine sizes the page lists.',
  },
  b11: {
    standard: 'ASME B1.1',
    provides: 'Inch thread major diameters, class 2A',
    links: [{ label: 'Engineers Edge, external screw thread chart', url: 'https://ns1.engineersedge.com/screw_threads_chart.htm' }],
    checked: 'Every size matches except #12, which the page does not list.',
  },
  iso8734: {
    standard: 'ISO 8734',
    provides: 'Metric dowel pin diameters, tolerance class m6',
    links: [
      { label: 'Engineers Edge, ISO metric dowel pins', url: 'https://engineersedge.com/hardware/iso_metric_dowel_pins_13805.htm' },
      { label: 'McMaster-Carr, ISO 8734 dowel pins', url: 'https://www.mcmaster.com/products/dowel-pins/specifications-met~iso-8734/' },
    ],
    checked: 'Most sizes match the first page. It shows +0.009 up to 3 mm and +0.021 at 16 mm; ISO 286 m6 gives +0.008 and +0.018, which are used here. The supplier also lists +0.008.',
  },
  b1882: {
    standard: 'ASME B18.8.2',
    provides: 'Inch dowel pin diameters, standard series',
    links: [
      { label: 'AmesWeb, dowel pin sizes chart', url: 'https://amesweb.info/Fasteners/Pins/Dowel-Pin-Sizes-Chart.aspx' },
      { label: 'Engineers Edge, machine dowel pins chart', url: 'https://engineersedge.com/hardware/machine_dowel_pins_chart_ansi_asme__13076.htm' },
    ],
    checked: 'Five sample sizes match these pages. The same rule, nominal plus 0.0001 to 0.0003 in, is used for the rest.',
  },
  fastenerFormulas: {
    standard: 'ASME Y14.5, Appendix B',
    provides: 'Floating and fixed fastener formulas, including tilt without a projected tolerance zone',
    links: [
      { label: 'Dimensioning and Tolerancing Handbook, chapter 22', url: 'https://www-eng.lbl.gov/~matthewjohnson/Drafting%20&%20Design/METROLOGY/Dimensioning%20and%20Tolerancing%20Handbook/81314_22.pdf' },
      { label: 'Eng-Tips, fixed fastener formulas from B.4 and B.5', url: 'https://www.eng-tips.com/threads/fixed-fastner-equation-projected-vs-non-projected-tolerance-zone.453267/latest' },
      { label: 'Eng-Tips, floating formula applied to each part', url: 'https://www.eng-tips.com/threads/floating-fastener-positional-tolerance.365585' },
    ],
    checked: 'The fixed formulas match the quoted appendix text. The appendix applies H = F + T to each part of a floating joint. This tool lets two parts share their clearance, and says so when a joint passes only because of that. The editions quoted are older than 2018.',
  },
});
export type SourceId = keyof typeof SOURCES;

export function sourcesForFastener(designation: string): SourceId[] {
  const f = findFastener(designation);
  if (!f) return [];
  if (f.kind === 'dowel') return [f.system === 'metric' ? 'iso8734' : 'b1882'];
  return [f.system === 'metric' ? 'iso965' : 'b11'];
}
export function sourcesForSize(spec: SizeSpec | undefined): SourceId[] {
  if (!spec) return [];
  if ('clearanceFor' in spec) return [findFastener(spec.clearanceFor)?.system === 'inch' ? 'b1828' : 'iso273', 'iso286'];
  return 'class' in spec ? [isB41(spec.class) ? 'b41' : 'iso286'] : [];
}
/** Short text for a size taken from a table, such as "20 H7". Undefined for sizes entered directly. */
export function sizeLabel(spec: SizeSpec | undefined): string | undefined {
  if (!spec) return undefined;
  if ('clearanceFor' in spec) return `${spec.clearanceFor}, ${spec.fit ?? 'normal'} clearance`;
  return 'class' in spec ? `${spec.nominal} ${spec.class}` : undefined;
}
const specOf = (model: Model, ref: string) => { const n = model.node(ref); return n.feature?.size ?? n.pattern?.size; };
export const sourcesFor = (model: Model, ref: string): SourceId[] => sourcesForSize(specOf(model, ref));
export const labelFor = (model: Model, ref: string): string | undefined => sizeLabel(specOf(model, ref));

/** Fasteners defined in the project itself have no external source. */
export const fastenerSources = (model: Model, id: string): SourceId[] =>
  model.project.fasteners?.some((f) => f.id === id) ? [] : sourcesForFastener(id);

/** Every reference a project's results rely on, in a stable order. */
export function projectSources(model: Model): SourceId[] {
  const used = new Set<SourceId>();
  for (const ref of model.nodes.keys()) sourcesFor(model, ref).forEach((s) => used.add(s));
  for (const f of model.project.fasteners ?? []) sourcesForSize(f.size).forEach((s) => used.add(s));
  for (const m of model.project.mates ?? []) if (m.type === 'bolted') { used.add('fastenerFormulas'); fastenerSources(model, m.fastener).forEach((s) => used.add(s)); }
  return (Object.keys(SOURCES) as SourceId[]).filter((s) => used.has(s));
}

export const SOURCE_NOTE = 'These are published reproductions, not the standards themselves. Check a purchased copy before using a value for release.';
export function sourcesMarkdown(): string {
  return [SOURCE_NOTE, '', '| Standard | Used for | Sources | How it was checked |', '| --- | --- | --- | --- |',
    ...Object.values(SOURCES).map((s) => `| ${s.standard} | ${s.provides} | ${s.links.map((l) => `[${l.label}](${l.url})`).join('<br>')} | ${s.checked} |`)].join('\n');
}
