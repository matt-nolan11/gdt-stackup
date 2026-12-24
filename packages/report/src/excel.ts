import { SOURCE_NOTE, type ProjectResult, type StackResult } from '@gdt-stackup/engine';
import { day, digits, jointVerdict, refs, usedSources, verdict, type ReportOptions } from './common.ts';
import { sheetName, writeXlsx, type Cell, type Sheet } from './xlsx.ts';

type Row = Sheet['rows'][number];
const head = (...t: string[]): Row => t.map((v) => ({ v, s: 'head' }));
const T = '0.0000001'; // matches the engine's tolerance for "equal", loosely in either unit
const title = (v: string): Row => [{ v, s: 'title' }];
const input = (v: number | undefined): Cell | null => (v === undefined ? null : { v, s: 'input' });
const same = (a: number, b: number) => Math.abs(a - b) < 1e-8;

function fitsSheet(r: ProjectResult, name: string): Sheet {
  const ref = refs(r), rows: Row[] = [title('Fits'), [{ v: 'Shaded cells can be edited; results recalculate. Negative clearance is interference.', s: 'note' }], [],
    head('Fit', 'Hole or slot', 'Table size', 'Min', 'Max', 'Pin or tab', 'Table size', 'Min', 'Max', 'Min clearance', 'Max clearance', 'Type', 'Limit min', 'Limit max', 'Boundary margin', 'Result', 'Sources')];
  for (const f of r.fits) {
    const n = rows.length + 1, judge = !(f.limits?.min !== undefined && f.limits.min < 0) && f.boundary;
    rows.push([f.name, f.internal, f.internalLabel ?? '', input(f.internalSize.min)!, input(f.internalSize.max)!, f.external, f.externalLabel ?? '', input(f.externalSize.min)!, input(f.externalSize.max)!,
      { f: `D${n}-I${n}`, v: f.minClearance }, { f: `E${n}-H${n}`, v: f.maxClearance },
      { f: `IF(J${n}>=-${T},"clearance",IF(K${n}<=${T},"interference","transition"))`, v: f.type },
      input(f.limits?.min), input(f.limits?.max), f.boundary ? { v: f.boundary.margin, s: 'num' } : null,
      f.pass === undefined ? null : { f: `IF(AND(IF(ISNUMBER(M${n}),J${n}>=M${n}-${T},TRUE),IF(ISNUMBER(N${n}),K${n}<=N${n}+${T},TRUE)${judge ? `,O${n}>=-${T}` : ''}),"PASS","FAIL")`, v: verdict(f.pass) },
      ref([...new Set([...f.internalSources, ...f.externalSources])])]);
  }
  if (r.fits.some((f) => f.boundary)) rows.push([], [{ v: 'Boundary margin comes from the position callouts and does not follow size edits here. Run the project again after changing sizes.', s: 'note' }]);
  return { name, widths: [28, 22, 22, 11, 11, 22, 22, 11, 11, 13, 13, 13, 11, 11, 11, 9, 12], rows };
}

function patternsSheet(r: ProjectResult, name: string): Sheet {
  const ref = refs(r), rows: Row[] = [title('Bolt patterns'), [{ v: 'All values are diametral and at the governing hole size. Shaded cells can be edited; results recalculate.', s: 'note' }], [],
    head('Joint', 'Case', 'Fastener', 'Max diameter F', 'First pattern', 'Hole H1', 'Tolerance T1', 'Second pattern', 'Hole H2', 'Tolerance T2', 'Projection P', 'Engagement D', 'Tilt factor', 'Used', 'Available', 'Margin', 'Rule', 'Own margin 1', 'Own margin 2', 'Smallest H1', 'Result', 'Sources')];
  for (const p of r.patterns) for (const q of p.pairs) {
    const n = rows.length + 1;
    rows.push([p.name, p.case, `${p.count} x ${p.fastener}`, input(p.fastenerMax)!, q.first, input(q.firstHole)!, input(q.firstTolerance)!, q.second, input(q.secondHole), input(q.secondTolerance)!, input(q.projection), input(q.engagement),
      { f: `IF(ISNUMBER(L${n}),1+2*K${n}/L${n},1)`, v: q.tiltFactor }, { f: `G${n}+M${n}*J${n}`, v: q.used },
      { f: `F${n}-D${n}+IF(ISNUMBER(I${n}),I${n}-D${n},0)`, v: q.available }, { f: `O${n}-N${n}`, v: q.margin }, p.eachPart ? 'each part alone' : 'shared',
      q.ownMargins ? { f: `F${n}-D${n}-G${n}`, v: q.ownMargins[0] } : null, q.ownMargins ? { f: `I${n}-D${n}-J${n}`, v: q.ownMargins[1] } : null,
      { f: `IF(Q${n}="each part alone",D${n}+G${n},F${n}-P${n})`, v: q.minFirstHole },
      { f: `IF(P${n}<-${T},"FAIL",IF(COUNTIF(R${n}:S${n},"<-${T}")>0,IF(Q${n}="shared","PASS, SHARED","FAIL"),"PASS"))`, v: jointVerdict({ pass: q.pass, sharesClearance: Math.min(...(q.ownMargins ?? [0])) < -1e-7 }) }, ref([...new Set([...p.fastenerSources, ...q.firstSources, ...q.secondSources, 'fastenerFormulas' as const])])]);
  }
  for (const p of r.patterns) for (const w of p.warnings) rows.push([{ v: `${p.name}: ${w}`, s: 'note' }]);
  return { name, widths: [24, 10, 16, 12, 22, 10, 11, 24, 10, 11, 11, 12, 10, 10, 11, 10, 16, 13, 13, 12, 15, 16], rows };
}

interface StackCells { sheet: Sheet; min: string; max: string; wc: string }
function stackSheet(r: ProjectResult, s: StackResult, name: string): StackCells {
  const ref = refs(r), rows: Row[] = [title(s.name), [`Direction: ${s.direction}. Path: ${s.path.join(' > ')}`], [{ v: 'Shaded cells can be edited; worst case and RSS recalculate. Monte Carlo is a stored result.', s: 'note' }], [],
    head('Contributor', 'Kind', 'Table size', 'Acts', 'Mean', 'Plus/minus', 'RSS share', 'Sources')];
  const a = rows.length + 1, b = a + s.contributors.length - 1, E = `E${a}:E${b}`, F = `F${a}:F${b}`, D = `D${a}:D${b}`;
  s.contributors.forEach((c, i) => rows.push([c.label, c.kind, c.tableSizes.join(', '), c.alongStack ? 'along stack' : 'any direction', input(c.mean)!, input(c.plusMinus)!,
    { f: `IF(SUMSQ(${F})=0,0,F${a + i}^2/SUMSQ(${F}))`, v: c.rssShare, s: 'pct' }, ref(c.sources)]));
  if (!s.contributors.length) rows.push(['No contributors']);
  rows.push([]);
  const at = () => rows.length + 1, m = at();
  const total = s.contributors.reduce((x, c) => x + c.plusMinus, 0), any = s.contributors.length > 0;
  rows.push([{ v: 'Mean', s: 'bold' }, null, null, null, any ? { f: `SUMIF(${D},"along stack",${E})`, v: s.mean } : s.mean]);
  rows.push([{ v: 'Off centre, from biased fits', s: 'bold' }, null, null, null, any ? { f: `ABS(SUMIF(${D},"any direction",${E}))`, v: s.offCentre } : s.offCentre]);
  rows.push([{ v: 'RSS safety factor', s: 'bold' }, null, null, null, { v: s.rssFactored.factor, s: 'input' }]);
  rows.push([{ v: 'Limits, min and max', s: 'bold' }, null, null, null, input(s.limits?.min), input(s.limits?.max)]);
  const limits = m + 3;
  rows.push([], head('Result', '', '', '', 'Min', 'Max', 'Plus/minus', 'Check'));
  const check = (n: number, p: boolean | undefined): Cell | null => (p === undefined ? null : { f: `IF(AND(IF(ISNUMBER(E${limits}),E${n}>=E${limits}-${T},TRUE),IF(ISNUMBER(F${limits}),F${n}<=F${limits}+${T},TRUE)),"PASS","FAIL")`, v: verdict(p) });
  const w = at(), simple = any && same(s.worstCase.min, s.mean - s.offCentre - total) && same(s.worstCase.max, s.mean + s.offCentre + total);
  rows.push(['Worst case', null, null, null, simple ? { f: `E${m}-E${m + 1}-G${w}`, v: s.worstCase.min } : s.worstCase.min, simple ? { f: `E${m}+E${m + 1}+G${w}`, v: s.worstCase.max } : s.worstCase.max,
    simple ? { f: `SUM(${F})`, v: total } : null, check(w, s.worstCase.pass)]);
  const rss = (label: string, x: StackResult['rss'], factor: string) => {
    const n = at();
    rows.push([label, null, null, null, any ? { f: `MAX(E${w},E${m}-E${m + 1}-G${n})`, v: x.min } : x.min, any ? { f: `MIN(F${w},E${m}+E${m + 1}+G${n})`, v: x.max } : x.max, any ? { f: `${factor}SQRT(SUMSQ(${F}))`, v: x.plusMinus } : x.plusMinus, check(n, x.pass)]);
  };
  rss('RSS', s.rss, ''); rss('RSS with safety factor', s.rssFactored, `E${m + 2}*`);
  rows.push([`Monte Carlo, 99.73% of ${s.monteCarlo.samples} samples`, null, null, null, s.monteCarlo.low, s.monteCarlo.high]);
  if (s.monteCarlo.yield !== undefined) rows.push(['Monte Carlo yield within limits', null, null, null, { v: s.monteCarlo.yield, s: 'pct' }]);
  rows.push([], [{ v: 'RSS treats each tolerance as 3 sigma and centered. Neither RSS range goes past the worst case.', s: 'note' }]);
  if (!simple) rows.push([{ v: 'Worst case is a stored result here: some contributors share a size, so adding them up would overstate it.', s: 'note' }]);
  for (const x of s.warnings) rows.push([{ v: x, s: 'note' }]);
  const q = `'${name.replace(/'/g, "''")}'!`;
  return { sheet: { name, widths: [40, 13, 22, 14, 13, 13, 13, 12], rows }, min: `${q}E${w}`, max: `${q}F${w}`, wc: `${q}H${w}` };
}

/** An .xlsx whose fits, bolt patterns, worst case and RSS are live formulas. */
export function excelReport(r: ProjectResult, options: ReportOptions = {}): Uint8Array {
  const taken = new Set<string>(), name = (n: string) => sheetName(n, taken), sheets: Sheet[] = [];
  const summary: Sheet = { name: name('Summary'), widths: [36, 16, 16, 16, 15], rows: [title(r.name), [`${r.standard}. Values in ${r.units}. ${day(options)}`], [], head('Check', 'Kind', 'Min', 'Max', 'Result')] };
  sheets.push(summary);
  if (r.fits.length) {
    const s = fitsSheet(r, name('Fits')); sheets.push(s);
    r.fits.forEach((f, i) => summary.rows.push([f.name, 'fit clearance', { f: `'${s.name}'!J${5 + i}`, v: f.minClearance }, { f: `'${s.name}'!K${5 + i}`, v: f.maxClearance }, f.pass === undefined ? null : { f: `'${s.name}'!P${5 + i}`, v: verdict(f.pass) }]));
  }
  if (r.patterns.length) {
    const s = patternsSheet(r, name('Bolt patterns')); sheets.push(s);
    let n = 5;
    for (const p of r.patterns) { const end = n + p.pairs.length - 1; summary.rows.push([p.name, 'bolt margin', { f: `MIN('${s.name}'!P${n}:P${end})`, v: Math.min(...p.pairs.map((q) => q.margin)) }, null, { f: `IF(COUNTIF('${s.name}'!U${n}:U${end},"FAIL")>0,"FAIL",IF(COUNTIF('${s.name}'!U${n}:U${end},"PASS, SHARED")>0,"PASS, SHARED","PASS"))`, v: jointVerdict(p) }]); n = end + 1; }
  }
  for (const x of r.stacks) {
    const s = stackSheet(r, x, name(x.name)); sheets.push(s.sheet);
    summary.rows.push([x.name, 'worst case', { f: s.min, v: x.worstCase.min }, { f: s.max, v: x.worstCase.max }, x.worstCase.pass === undefined ? null : { f: s.wc, v: verdict(x.worstCase.pass) }]);
  }
  const used = usedSources(r);
  if (used.length) {
    const rows: Row[] = [title('Sources'), [{ v: SOURCE_NOTE, s: 'note' }], [], head('No.', 'Standard', 'Used for', 'How it was checked', 'Link')];
    used.forEach((s, i) => s.links.forEach((l, k) => rows.push(k ? ['', '', '', '', { v: l.label, s: 'link', link: l.url }] : [`[${i + 1}]`, { v: s.standard, s: 'wrap' }, { v: s.provides, s: 'wrap' }, { v: s.checked, s: 'wrap' }, { v: l.label, s: 'link', link: l.url }])));
    sheets.push({ name: name('Sources'), widths: [6, 24, 44, 70, 54], rows });
  }
  return writeXlsx(sheets, digits(r));
}
