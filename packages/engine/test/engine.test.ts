import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyzeProject, clearanceHole, findFastener, isoDeviations, listFasteners, ProjectError, validateProject, type Project } from '../src/index.ts';

const load = (n: string): Project => JSON.parse(readFileSync(new URL(`../../../examples/${n}.json`, import.meta.url), 'utf8'));
const near = (a: number, b: number, tol = 5e-5, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} expected ${b}, got ${a}`);
const plane = (...ids: string[]) => ids.map((id) => ({ id, kind: 'plane' as const }));

test('benchmark 1: size fits', () => {
  const [g6, p6] = analyzeProject(load('1-size-fits')).fits;
  near(g6!.minClearance, 0.007); near(g6!.maxClearance, 0.041); assert.equal(g6!.type, 'clearance');
  near(p6!.minClearance, -0.035); near(p6!.maxClearance, -0.001); assert.equal(p6!.type, 'interference');
});
test('benchmark 2: floating pattern', () => {
  const [j] = analyzeProject(load('2-floating-pattern')).patterns;
  assert.equal(j!.case, 'floating'); assert.equal(j!.pass, true);
  near(j!.pairs[0]!.available, 1.2); near(j!.pairs[0]!.used, 1); near(j!.pairs[0]!.margin, 0.2);
});
test('benchmark 3: fixed pattern, with zero margin counted as a pass', () => {
  const [a, b] = analyzeProject(load('3-fixed-pattern')).patterns;
  assert.equal(a!.case, 'fixed'); assert.equal(a!.pass, true); near(a!.pairs[0]!.margin, 0);
  assert.equal(b!.pass, false); near(b!.pairs[0]!.margin, -0.3333); near(b!.pairs[0]!.minFirstHole, 6.9333);
});
test('benchmark 4: axial stack', () => {
  const [s] = analyzeProject(load('4-axial-stack')).stacks;
  near(s!.mean, 0.32); near(s!.worstCase.min, 0.1); near(s!.worstCase.max, 0.54);
  near(s!.rss.min, 0.2095); near(s!.rss.max, 0.4305);
  near(s!.rssFactored.min, 0.1543); near(s!.rssFactored.max, 0.4857); assert.equal(s!.rssFactored.factor, 1.5);
  near(s!.contributors[0]!.rssShare, 0.295, 5e-4); near(s!.contributors[3]!.rssShare, 0.205, 5e-4);
});
test('benchmark 5: radial stack', () => {
  const [s] = analyzeProject(load('5-radial-stack')).stacks;
  near(s!.mean, 0.2125); near(s!.worstCase.min, 0.1155); near(s!.worstCase.max, 0.3095); near(s!.rss.min, 0.1723); near(s!.rss.max, 0.2527);
  assert.ok(s!.monteCarlo.low > s!.worstCase.min && s!.monteCarlo.high < s!.worstCase.max);
});
test('benchmark 6: inch fixed pattern', () => {
  const [a, b] = analyzeProject(load('6-inch-fixed-pattern')).patterns;
  near(a!.pairs[0]!.margin, 0.007, 1e-6); near(b!.pairs[0]!.margin, -0.006333, 1e-6);
});

test('suggested splits use exactly the available tolerance', () => {
  for (const name of ['2-floating-pattern', '3-fixed-pattern', '6-inch-fixed-pattern'])
    for (const { pairs } of analyzeProject(load(name)).patterns) for (const p of pairs) near(p.split.first + p.tiltFactor * p.split.second, p.available, 1e-8);
});

test('ISO 286 deviations match published limits', () => {
  const cases: [number, string, number, number][] = [
    [20, 'H7', 21, 0], [20, 'g6', -7, -20], [20, 'k6', 15, 2], [20, 'p6', 35, 22], [20, 'K7', 6, -15], [20, 'N7', -7, -28], [20, 'P7', -14, -35],
    [20, 'M6', -4, -17], [20, 'S7', -27, -48], [20, 'JS7', 10.5, -10.5], [60, 'r6', 60, 41], [50, 'f7', -25, -50], [3, 'N7', -4, -14], [30, 'H8', 33, 0], [30.01, 'H8', 39, 0],
  ];
  for (const [n, c, up, lo] of cases) { const d = isoDeviations(n, c); near(d.upper * 1000, up, 1e-9, `${n} ${c}`); near(d.lower * 1000, lo, 1e-9, `${n} ${c}`); }
  assert.throws(() => isoDeviations(20, 'Z9')); assert.throws(() => isoDeviations(600, 'H7'));
});

test('fastener library matches published thread limits', () => {
  const min: [string, number][] = [['M6', 5.794], ['M3', 2.874], ['M10x1.5', 9.732], ['1/4-20', 0.2408], ['#10-32', 0.1831], ['1/2-13', 0.4876], ['3/8-16', 0.3643]];
  for (const [d, m] of min) near(findFastener(d)!.min, m, 1.01e-4, d);
  assert.equal(findFastener('m6 × 1')!.designation, 'M6x1'); assert.equal(findFastener('1/4')!.designation, '1/4-20');
  assert.equal(findFastener('1/4-28 UNF')!.designation, '1/4-28'); assert.equal(findFastener('dowel 1/4')!.kind, 'dowel'); assert.equal(findFastener('M7'), undefined);
  for (const f of listFasteners()) assert.ok(f.min > 0 && f.max >= f.min && (f.kind === 'dowel' || f.min < f.nominal), f.designation);
});
test('clearance holes match published minimum and maximum', () => {
  near(clearanceHole('M6').min, 6.6); near(clearanceHole('M6').max, 6.82);
  const inch: [string, 'close' | 'normal' | 'loose', number, number][] = [['1/4', 'close', 0.266, 0.272], ['1/4', 'normal', 0.281, 0.29], ['1/4', 'loose', 0.297, 0.311], ['#10', 'normal', 0.221, 0.228], ['1/2', 'close', 0.531, 0.538]];
  for (const [d, fit, lo, hi] of inch) { const h = clearanceHole(d, fit); near(h.min / 25.4, lo, 1e-9); near(h.max / 25.4, hi, 1.01e-3, `${d} ${fit}`); }
  assert.throws(() => clearanceHole('#12'), /No standard clearance/);
});

/** Plate with a bored hole located by position at MMC, measured to the near hole edge. */
const edgeProject = (modifier: 'RFS' | 'MMC'): Project => ({
  schemaVersion: 1, name: 'edge', units: 'mm',
  parts: [{ id: 'p', features: [...plane('side'), { id: 'h', kind: 'hole', size: { min: 10, max: 10.4 }, position: { tolerance: 0.2, modifier } }],
    dimensions: [{ id: 'x', type: 'linear', from: 'side', to: 'h', nominal: 20, basic: true, positionOf: 'to' }] }],
  stacks: [{ id: 's', direction: 'linear', start: { ref: 'p.side' }, end: { ref: 'p.h', side: '-' } }],
});
test('bonus tolerance stays tied to hole size in worst case', () => {
  // The far limit of the edge at MMC callout is fixed by virtual condition: 20 - 9.8/2.
  const mmc = analyzeProject(edgeProject('MMC')).stacks[0]!, rfs = analyzeProject(edgeProject('RFS')).stacks[0]!;
  near(mmc.worstCase.max, 15.1); near(mmc.worstCase.min, 20 - 5.2 - 0.3);
  near(rfs.worstCase.max, 15.1); near(rfs.worstCase.min, 20 - 5.2 - 0.1);
});

test('worst case bounds every random build and is reached', () => {
  const s = analyzeProject(edgeProject('MMC')).stacks[0]!;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < 200_000; i++) {
    const size = 10 + 0.4 * Math.random(), v = 20 + (Math.random() * 2 - 1) * (0.2 + size - 10) / 2 - size / 2;
    lo = Math.min(lo, v); hi = Math.max(hi, v);
  }
  assert.ok(lo >= s.worstCase.min && hi <= s.worstCase.max); near(lo, s.worstCase.min, 0.01); near(hi, s.worstCase.max, 0.01);
});

test('parts in different units combine', () => {
  const p: Project = { schemaVersion: 1, name: 'mixed', units: 'mm',
    parts: [{ id: 'a', units: 'in', features: plane('l', 'r'), dimensions: [{ id: 'w', type: 'linear', from: 'l', to: 'r', nominal: 1, upper: 0.01, lower: -0.01 }] },
      { id: 'b', units: 'mm', features: plane('l', 'r'), dimensions: [{ id: 'w', type: 'linear', from: 'l', to: 'r', nominal: 10, upper: 0.1, lower: -0.1 }] }],
    mates: [{ id: 'c', type: 'contact', a: 'a.r', b: 'b.l' }],
    stacks: [{ id: 's', direction: 'linear', start: { ref: 'a.l' }, end: { ref: 'b.r' } }] };
  const mm = analyzeProject(p).stacks[0]!, inch = analyzeProject({ ...p, units: 'in' }).stacks[0]!;
  near(mm.mean, 35.4, 1e-9); near(mm.worstCase.max, 35.754, 1e-9); near(inch.worstCase.max * 25.4, 35.754, 1e-7);
});

test('one part can mix inch and metric features and dimensions', () => {
  const r = analyzeProject(load('7-mixed-units')), [running, seat] = r.fits, s = r.stacks[0]!;
  near(running!.minClearance, 0.0008, 1e-9); near(running!.maxClearance, 0.0028, 1e-9);
  near(seat!.minClearance * 25.4, -0.02, 1e-6); near(seat!.maxClearance * 25.4, -0.001, 1e-6);
  near(s.mean, 2 - 12.25 / 25.4, 1e-9); near(s.worstCase.min, 1.995 - 12.3 / 25.4, 1e-9);
});

test('RSS is reported plain and with a safety factor, neither past the worst case', () => {
  const p = load('4-axial-stack'), s = p.stacks![0]!;
  s.rssFactor = 3;
  const r = analyzeProject(p).stacks[0]!;
  near(r.rss.min, 0.2095); assert.equal(r.rss.limited, false);
  near(r.rssFactored.min, 0.1); near(r.rssFactored.plusMinus, 0.3314); assert.equal(r.rssFactored.limited, true);
  s.rssFactor = 0.5; assert.throws(() => analyzeProject(p), /rssFactor must be at least 1/);
});

test('float settings: free, centered and biased', () => {
  const p = load('5-radial-stack'), set = (float: any) => { for (const m of p.mates!) (m as any).float = float; return analyzeProject(p).stacks[0]!; };
  near(set('centered').worstCase.min, 0.1155 + 0.0205);
  // Biasing both fits the same way still allows the same tightest and widest points.
  const biased = set({ biased: 1 });
  near(biased.worstCase.min, 0.1155); near(biased.worstCase.max, 0.3095); near(biased.mean, 0.2125);
  near(set({ biased: -1 }).worstCase.min, 0.1155);
});

test('a bolted joint carries bolt float and position into a stack', () => {
  const p = load('2-floating-pattern');
  for (const part of p.parts) { part.features = plane('edge'); part.dimensions = [{ id: 'x', type: 'linear', from: 'edge', to: 'holes', nominal: 15, basic: true }]; }
  p.stacks = [{ id: 'flush', direction: 'linear', start: { ref: 'plateA.edge' }, end: { ref: 'plateB.edge' } }];
  const s = analyzeProject(p).stacks[0]!, bolt = findFastener('M6')!.min, hole = 6.82;
  near(s.mean, 0); near(s.worstCase.max, hole - bolt + 0.5 + 0.22); near(s.worstCase.min, -s.worstCase.max);
});

test('composite position: lower segment governs only when the pattern locates the parts', () => {
  const p = load('2-floating-pattern');
  for (const part of p.parts) Object.assign(part.patterns![0]!.position, { tolerance: 1, lower: 0.2 });
  assert.equal(analyzeProject(p).patterns[0]!.pass, false);
  (p.mates![0] as any).locatedBy = 'pattern';
  near(analyzeProject(p).patterns[0]!.pairs[0]!.margin, 0.8);
});

test('three clamped parts are checked pair by pair', () => {
  const p = load('2-floating-pattern');
  p.parts.push({ ...structuredClone(p.parts[0]!), id: 'plateC' }); (p.mates![0] as any).patterns.push('plateC.holes');
  p.parts[2]!.patterns![0]!.position.tolerance = 0.9;
  const j = analyzeProject(p).patterns[0]!;
  assert.deepEqual(j.pairs.map((q) => q.pass), [true, false, false]); assert.equal(j.pass, false);
});

test('Monte Carlo is repeatable and seeded', () => {
  const run = (seed: number) => analyzeProject(load('5-radial-stack'), { seed, samples: 5000 }).stacks[0]!.monteCarlo;
  assert.deepEqual(run(7), run(7)); assert.notEqual(run(7).mean, run(8).mean);
});

test('explicit paths are honoured and bad ones explained', () => {
  const p = load('4-axial-stack'), s = p.stacks![0]!;
  s.path = ['brg2.width', 'c3', 'spacer.width', 'c2', 'brg1.width', 'c1', 'housing.depth'];
  near(analyzeProject(p).stacks[0]!.mean, 0.32);
  s.path = ['c1']; assert.throws(() => analyzeProject(p), /does not connect/);
});

test('validation reports every problem with its location', () => {
  const p = load('3-fixed-pattern') as any;
  p.parts[0].patterns[0].position.tolerence = 1; p.parts[1].patterns[0].count = 2.5; p.typo = 1;
  const paths = validateProject(p).map((i) => i.path);
  for (const x of ['project.typo', 'project.parts[0].patterns[0].position.tolerence', 'project.parts[1].patterns[0].count']) assert.ok(paths.includes(x), x);
  const q = load('3-fixed-pattern') as any; q.mates[0].fastener = 'M7';
  assert.throws(() => analyzeProject(q), (e: unknown) => e instanceof ProjectError && /unknown fastener "M7"/.test(e.message));
  for (const junk of [null, [], 3, {}, { schemaVersion: 1, name: 'x', units: 'mm', parts: [null] }]) assert.ok(validateProject(junk).length > 0);
});

test('a floating joint can be set to check each part alone', () => {
  const p = load('2-floating-pattern'), m = p.mates![0] as any;
  p.parts[0]!.patterns![0]!.position.tolerance = 0.7; p.parts[1]!.patterns![0]!.position.tolerance = 0.4;
  const shared = analyzeProject(p).patterns[0]!;
  assert.deepEqual([shared.pass, shared.sharesClearance], [true, true]); near(shared.pairs[0]!.ownMargins![0], -0.1); near(shared.pairs[0]!.ownMargins![1], 0.2);
  m.checkEachPart = true;
  const alone = analyzeProject(p).patterns[0]!;
  assert.deepEqual([alone.pass, alone.sharesClearance, alone.eachPart], [false, false, true]);
  near(alone.pairs[0]!.minFirstHole, 6.7); near(alone.pairs[0]!.maxFirstTolerance, 0.6);
});
test('names may contain spaces but not the characters references are built from', () => {
  const p = load('1-size-fits') as any;
  p.parts[0].id = 'Main hub'; for (const m of p.mates) m.a = 'Main hub.bore';
  assert.deepEqual(validateProject(p), []);
  for (const bad of ['a.b', 'a:b', 'a/b', 'a~b', ' a', '', 7]) { p.parts[0].id = bad; assert.ok(validateProject(p).length > 0, String(bad)); }
});

test('the chain follows the stack in order and adds up to the mean', () => {
  for (const name of ['4-axial-stack', '5-radial-stack', '7-mixed-units']) {
    const s = analyzeProject(load(name), { samples: 10 }).stacks[0]!;
    near(s.chain.reduce((a, c) => a + c.mean, 0), s.mean, 1e-8, name);
    near(s.chain.reduce((a, c) => a + c.plusMinus, 0), s.contributors.reduce((a, c) => a + c.plusMinus, 0), 1e-8, name);
    const steps = s.chain.filter((c) => c.kind !== 'surface');
    assert.deepEqual(steps.map((c) => c.id), s.path);
    steps.slice(1).forEach((c, i) => assert.equal(c.from, steps[i]!.to));
    assert.deepEqual(s.chain.flatMap((c) => c.contributors).sort(), s.contributors.map((c) => c.id).sort());
  }
});
