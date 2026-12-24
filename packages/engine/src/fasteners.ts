import { itGrade } from './iso286.ts';
import type { ClearanceFit, Units } from './types.ts';
import { toMm } from './units.ts';

/**
 * Standard fastener library.
 * Clearance holes: ISO 273 (metric) and ASME B18.2.8 (inch) minimum diameters; the maximum is the
 * minimum plus H12, H13 or H14 for close, normal and loose.
 * Major diameters: maximum is the nominal size; minimum follows ISO 965 6g or ASME B1.1 class 2A.
 */
export interface FastenerSize {
  designation: string;
  system: 'metric' | 'inch';
  kind: 'thread' | 'dowel';
  units: Units;
  nominal: number;
  /** mm pitch (metric) or threads per inch (inch). */
  pitch?: number;
  series?: 'coarse' | 'fine';
  /** Outside diameter limits, in `units`. */
  min: number;
  max: number;
  /** Minimum clearance hole diameters, in `units`. */
  clearance?: Record<ClearanceFit, number>;
}

type Clear = [number, number, number] | null;
const METRIC: [number, number, number[], Clear][] = [
  [1.6, 0.35, [], [1.7, 1.8, 2]], [2, 0.4, [], [2.2, 2.4, 2.6]], [2.5, 0.45, [], [2.7, 2.9, 3.1]],
  [3, 0.5, [], [3.2, 3.4, 3.6]], [3.5, 0.6, [], [3.7, 3.9, 4.2]], [4, 0.7, [], [4.3, 4.5, 4.8]],
  [5, 0.8, [], [5.3, 5.5, 5.8]], [6, 1, [0.75], [6.4, 6.6, 7]], [8, 1.25, [1], [8.4, 9, 10]],
  [10, 1.5, [1.25, 1], [10.5, 11, 12]], [12, 1.75, [1.5, 1.25], [13, 13.5, 14.5]], [14, 2, [1.5], [15, 15.5, 16.5]],
  [16, 2, [1.5], [17, 17.5, 18.5]], [18, 2.5, [1.5], [19, 20, 21]], [20, 2.5, [1.5], [21, 22, 24]],
  [22, 2.5, [1.5], [23, 24, 26]], [24, 3, [2], [25, 26, 28]], [27, 3, [2], [28, 30, 32]], [30, 3.5, [2], [31, 33, 35]],
];
/** Pitch: [allowance es, major diameter tolerance] in micrometres, 6g. */
const G6: Record<string, [number, number]> = {
  '0.35': [19, 85], '0.4': [19, 95], '0.45': [20, 100], '0.5': [20, 106], '0.6': [21, 125], '0.7': [22, 140],
  '0.75': [22, 140], '0.8': [24, 150], '1': [26, 180], '1.25': [28, 212], '1.5': [32, 236], '1.75': [34, 265],
  '2': [38, 280], '2.5': [42, 335], '3': [48, 375], '3.5': [53, 425],
};
const INCH: [string, number, number | null, number | null, Clear][] = [
  ['#0', 0.06, null, 80, [0.067, 0.076, 0.094]], ['#1', 0.073, 64, 72, null], ['#2', 0.086, 56, 64, [0.094, 0.102, 0.116]],
  ['#3', 0.099, 48, 56, null], ['#4', 0.112, 40, 48, [0.12, 0.128, 0.144]], ['#5', 0.125, 40, 44, [0.141, 0.156, 0.172]],
  ['#6', 0.138, 32, 40, [0.154, 0.17, 0.185]], ['#8', 0.164, 32, 36, [0.18, 0.196, 0.213]],
  ['#10', 0.19, 24, 32, [0.206, 0.221, 0.238]], ['#12', 0.216, 24, 28, null], ['1/4', 0.25, 20, 28, [0.266, 0.281, 0.297]],
  ['5/16', 0.3125, 18, 24, [0.328, 0.344, 0.359]], ['3/8', 0.375, 16, 24, [0.391, 0.406, 0.422]],
  ['7/16', 0.4375, 14, 20, [0.453, 0.469, 0.484]], ['1/2', 0.5, 13, 20, [0.531, 0.562, 0.609]],
  ['9/16', 0.5625, 12, 18, null], ['5/8', 0.625, 11, 18, [0.656, 0.688, 0.734]], ['3/4', 0.75, 10, 16, [0.781, 0.812, 0.906]],
  ['7/8', 0.875, 9, 14, [0.906, 0.938, 1.031]], ['1', 1, 8, 12, [1.031, 1.094, 1.156]],
  ['1-1/8', 1.125, 7, 12, [1.156, 1.219, 1.312]], ['1-1/4', 1.25, 7, 12, [1.281, 1.344, 1.438]],
  ['1-3/8', 1.375, 6, 12, [1.438, 1.5, 1.609]], ['1-1/2', 1.5, 6, 12, [1.562, 1.625, 1.734]],
];
const DOWEL_MM = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10, 12, 16, 20];
const DOWEL_IN: [string, number][] = [['1/16', 1 / 16], ['3/32', 3 / 32], ['1/8', 1 / 8], ['5/32', 5 / 32], ['3/16', 3 / 16], ['1/4', 1 / 4],
  ['5/16', 5 / 16], ['3/8', 3 / 8], ['7/16', 7 / 16], ['1/2', 1 / 2], ['5/8', 5 / 8], ['3/4', 3 / 4]];

/** Rounds half up, ignoring binary noise such as 0.00375 being stored slightly low. */
const clean = (v: number, digits: number) => Number((v + 1e-9).toFixed(digits));
const clear = (c: Clear) => (c ? { clearance: { close: c[0], normal: c[1], loose: c[2] } } : {});

function min2A(d: number, tpi: number): number {
  if (d === 0.625 && tpi === 11) return 0.6113; // published value; the formula lands on a rounding tie
  const p = 1 / tpi, p23 = Math.cbrt(p * p);
  const allowance = 0.3 * (0.0015 * Math.cbrt(d) + 0.0015 * Math.sqrt(d) + 0.015 * p23);
  return clean(d - clean(allowance, 4) - clean(0.06 * p23, 4), 4);
}

function build(): FastenerSize[] {
  const out: FastenerSize[] = [];
  for (const [d, coarse, fine, c] of METRIC)
    for (const p of [coarse, ...fine]) {
      const [es, td] = G6[String(p)]!;
      out.push({ designation: `M${d}x${p}`, system: 'metric', kind: 'thread', units: 'mm', nominal: d, pitch: p,
        series: p === coarse ? 'coarse' : 'fine', min: clean(d - (es + td) / 1000, 3), max: d, ...clear(c) });
    }
  for (const [name, d, unc, unf, c] of INCH)
    for (const [tpi, series] of [[unc, 'coarse'], [unf, 'fine']] as const)
      if (tpi) out.push({ designation: `${name}-${tpi}`, system: 'inch', kind: 'thread', units: 'in', nominal: d, pitch: tpi,
        series, min: min2A(d, tpi), max: d, ...clear(c) });
  // Metric dowels: ISO 8734, m6. Inch dowels: ASME B18.8.2 standard series.
  for (const d of DOWEL_MM) {
    const ei = d <= 3 ? 0.002 : d <= 6 ? 0.004 : d <= 10 ? 0.006 : d <= 18 ? 0.007 : 0.008;
    out.push({ designation: `DOWEL ${d}`, system: 'metric', kind: 'dowel', units: 'mm', nominal: d,
      min: clean(d + ei, 3), max: clean(d + ei + itGrade(d, 6), 3) });
  }
  for (const [name, d] of DOWEL_IN)
    out.push({ designation: `DOWEL ${name}`, system: 'inch', kind: 'dowel', units: 'in', nominal: d, min: clean(d + 0.0001, 6), max: clean(d + 0.0003, 6) });
  return out;
}

const LIBRARY = build();
const key = (s: string) => s.trim().toUpperCase().replace(/×/g, 'X').replace(/["\s]/g, '').replace(/UN[CF]$/, '');
const INDEX = new Map<string, FastenerSize>();
for (const f of LIBRARY) {
  INDEX.set(key(f.designation), f);
  if (f.kind === 'thread') {
    // "M6" and "1/4" mean the coarse thread, or the only one there is.
    const short = f.system === 'metric' ? `M${f.nominal}` : f.designation.slice(0, f.designation.lastIndexOf('-'));
    if (!INDEX.has(key(short))) INDEX.set(key(short), f);
  }
}

export const listFasteners = (filter: Partial<Pick<FastenerSize, 'system' | 'kind' | 'series'>> = {}): FastenerSize[] =>
  LIBRARY.filter((f) => Object.entries(filter).every(([k, v]) => v === undefined || f[k as keyof FastenerSize] === v))
    .map((f) => structuredClone(f));

export function findFastener(designation: string): FastenerSize | undefined {
  const f = INDEX.get(key(designation));
  return f && structuredClone(f);
}

const GRADE: Record<ClearanceFit, number> = { close: 12, normal: 13, loose: 14 };
/** Standard clearance hole limits in mm. */
export function clearanceHole(designation: string, fit: ClearanceFit = 'normal'): { min: number; max: number } {
  const f = findFastener(designation);
  if (!f) throw new Error(`Unknown fastener "${designation}"`);
  if (!f.clearance) throw new Error(`No standard clearance hole is listed for ${f.designation}; enter the hole size directly`);
  const min = toMm(f.clearance[fit], f.units);
  return { min, max: min + itGrade(min, GRADE[fit]) };
}
