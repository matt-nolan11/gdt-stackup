#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { analyzeProject, buildEdges, findPaths, listFasteners, loadProject, ProjectError, SOURCES, validateProject, type ProjectResult } from '@gdt-stackup/engine';

const HELP = `gdt: fits, bolt patterns and tolerance stacks (ASME Y14.5-2018)

  gdt run <project.json> [--json] [--samples n] [--seed n]
  gdt validate <project.json>
  gdt paths <project.json> <start> <end> [--radial]
  gdt export <project.json> <report.xlsx|report.pdf>
  gdt fasteners [metric|inch] [--json]
  gdt sources [--json]

Use - as the file name to read from standard input.
Exit codes: 0 ok, 1 a check failed, 2 the input could not be used.`;

/** References used, as a closing list. */
const references = (r: ProjectResult) => r.sources.flatMap((id) => [`  ${SOURCES[id].standard}: ${SOURCES[id].provides}`, ...SOURCES[id].links.map((l) => `    ${l.url}`)]);

function report(r: ProjectResult): string {
  const d = r.units === 'mm' ? 4 : 5, n = (v: number) => (v === 0 ? 0 : v).toFixed(d), out: string[] = [`${r.name}  (${r.units}, ${r.standard})`];
  const flag = (p?: boolean) => (p === undefined ? '' : p ? '  PASS' : '  FAIL');
  const pct = (v: number) => `${(100 * v).toFixed(1)}%`.padStart(7);
  for (const f of r.fits) {
    out.push('', `FIT  ${f.name}${flag(f.pass)}`, `  clearance ${n(f.minClearance)} to ${n(f.maxClearance)}  (${f.type})`);
    if (f.boundary) out.push(`  mating boundary: ${n(f.boundary.internal)} internal, ${n(f.boundary.external)} external, margin ${n(f.boundary.margin)}`);
  }
  for (const p of r.patterns) {
    out.push('', `BOLT PATTERN  ${p.name}${p.sharesClearance && p.pass ? '  PASS, by sharing clearance' : flag(p.pass)}`, `  ${p.case}, ${p.count} x ${p.fastener}, max diameter ${n(p.fastenerMax)}`);
    for (const q of p.pairs) out.push(`  ${q.first} / ${q.second}`,
      `    tolerance used ${n(q.used)} of ${n(q.available)}, margin ${n(q.margin)}${q.tiltFactor > 1 ? `  (tilt factor ${q.tiltFactor.toFixed(3)})` : ''}`,
      `    smallest passing hole ${n(q.minFirstHole)}; suggested split ${n(q.split.first)} / ${n(q.split.second)}`);
    for (const w of p.warnings) out.push(`  note: ${w}`);
  }
  for (const s of r.stacks) {
    const m = s.monteCarlo;
    out.push('', `STACK  ${s.name}  (${s.direction})`, `  path         ${s.path.join(' > ')}`, `  mean         ${n(s.mean)}`,
      `  worst case   ${n(s.worstCase.min)} to ${n(s.worstCase.max)}${flag(s.worstCase.pass)}`, `  RSS          ${n(s.rss.min)} to ${n(s.rss.max)}${flag(s.rss.pass)}`,
      `  RSS x ${String(s.rssFactored.factor).padEnd(6)} ${n(s.rssFactored.min)} to ${n(s.rssFactored.max)}${flag(s.rssFactored.pass)}${s.rssFactored.limited ? '  (held to worst case)' : ''}`,
      `  Monte Carlo  ${n(m.low)} to ${n(m.high)}  (99.73%, ${m.samples} samples${m.yield === undefined ? '' : `, yield ${(100 * m.yield).toFixed(3)}%`})`,
      `  ${'contributor'.padEnd(44)} ${'+/-'.padStart(9)}  RSS share`);
    for (const c of s.contributors) out.push(`  ${c.label.padEnd(44)} ${n(c.plusMinus).padStart(9)}  ${pct(c.rssShare)}`);
    for (const w of s.warnings) out.push(`  note: ${w}`);
  }
  if (r.sources.length) out.push('', 'SOURCES', ...references(r));
  return out.join('\n');
}

async function main(): Promise<number> {
  const { values: v, positionals: [command, ...args] } = parseArgs({ allowPositionals: true, options: {
    json: { type: 'boolean' }, radial: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, samples: { type: 'string' }, seed: { type: 'string' } } });
  if (v.help || !command) { console.log(HELP); return 0; }
  const read = (): unknown => {
    if (!args[0]) throw new Error('Name a project file');
    return JSON.parse(readFileSync(args[0] === '-' ? 0 : args[0], 'utf8'));
  };
  const int = (s: string | undefined, name: string) => {
    if (s === undefined) return undefined;
    if (!/^\d+$/.test(s)) throw new Error(`--${name} must be a whole number`);
    return Number(s);
  };
  if (command === 'run') {
    const samples = int(v.samples, 'samples'), seed = int(v.seed, 'seed');
    const r = analyzeProject(read(), { ...(samples === undefined ? {} : { samples }), ...(seed === undefined ? {} : { seed }) });
    console.log(v.json ? JSON.stringify(r, null, 2) : report(r));
    return [...r.fits, ...r.patterns, ...r.stacks.map((s) => s.worstCase)].some((x) => x.pass === false) ? 1 : 0;
  }
  if (command === 'export') {
    const out = args[1] ?? '', kind = /\.(xlsx|pdf)$/i.exec(out)?.[1]?.toLowerCase();
    if (!kind) throw new Error('Name an output file ending in .xlsx or .pdf');
    const r = analyzeProject(read());
    writeFileSync(out, kind === 'xlsx' ? (await import('@gdt-stackup/report/excel')).excelReport(r) : (await import('@gdt-stackup/report/pdf')).pdfReport(r));
    console.log(`Saved ${out}`);
    return 0;
  }
  if (command === 'sources') {
    if (v.json) console.log(JSON.stringify(SOURCES, null, 2));
    else for (const s of Object.values(SOURCES)) console.log(`${s.standard}\n  ${s.provides}\n  ${s.checked}\n${s.links.map((l) => `  ${l.label}: ${l.url}`).join('\n')}\n`);
    return 0;
  }
  if (command === 'validate') {
    const issues = validateProject(read());
    console.log(issues.length ? issues.map((i) => `${i.path} ${i.message}`).join('\n') : 'Project is valid');
    return issues.length ? 2 : 0;
  }
  if (command === 'paths') {
    const model = loadProject(read());
    if (!args[1] || !args[2]) throw new Error('Name a start and an end feature');
    model.node(args[1]); model.node(args[2]);
    const paths = findPaths(buildEdges(model), v.radial ? 'radial' : 'linear', args[1], args[2]);
    console.log(paths.length ? paths.map((p) => p.map((s) => s.edge.id).join(' > ')).join('\n') : 'No path found');
    return paths.length ? 0 : 1;
  }
  if (command === 'fasteners') {
    if (args[0] && args[0] !== 'metric' && args[0] !== 'inch') throw new Error('Choose metric or inch');
    const list = listFasteners(args[0] ? { system: args[0] as 'metric' | 'inch' } : {});
    if (v.json) console.log(JSON.stringify(list, null, 2));
    else {
      console.log('designation    unit  diameter min-max        close   normal  loose');
      for (const f of list) console.log(`${f.designation.padEnd(14)} ${f.units}    ${`${f.min} - ${f.max}`.padEnd(22)}${f.clearance ? Object.values(f.clearance).map((x) => String(x).padEnd(8)).join('') : '-'}`);
    }
    return 0;
  }
  throw new Error(`Unknown command "${command}"\n\n${HELP}`);
}

try { process.exitCode = await main(); } catch (e) {
  console.error(e instanceof ProjectError ? `Project has ${e.issues.length} problem(s):\n${e.message}` : (e as Error).message);
  process.exitCode = 2;
}
