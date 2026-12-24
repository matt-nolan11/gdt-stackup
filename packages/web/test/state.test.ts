import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { analyzeProject, buildEdges, findPaths, validateProject } from '@gdt-stackup/engine';
import { addCopy, blank, contactToGap, evaluate, explainPaths, parseNumber, reachable, removeCopy, removeFeature, removePart, renameCopy, renameInPart, renameMate, renamePart, results, unique, type Draft } from '../src/state.ts';

const load = (n: string): Draft => JSON.parse(readFileSync(new URL(`../../../examples/${n}.json`, import.meta.url), 'utf8'));
const mean = (p: Draft) => analyzeProject(p, { samples: 100 }).stacks[0]!.worstCase.max;

test('numbers accept decimals, signs and fractions', () => {
  for (const [t, v] of [['0.25', 0.25], ['-.005', -0.005], ['+2.', 2], ['1/4', 0.25], ['1 1/4', 1.25], ['1-1/4', 1.25], ['-3/8', -0.375], ['\u22120.1', -0.1], ['', null], ['1,5', '1,5'], ['1/0', '1/0'], ['abc', 'abc']] as const) assert.equal(parseNumber(t), v, t);
});
test('renaming keeps every reference, including stack paths and distributions', () => {
  const p = load('5-radial-stack'), before = mean(p), s = p.stacks[0];
  s.path = analyzeProject(p, { samples: 1 }).stacks[0]!.path;
  s.distributions = { 'housing.wall/size': 'uniform', bearingInBore: 'normal', 'housing.wallPosition': 'uniform' };
  renamePart(p, p.parts[0], 'Main housing');
  renameInPart(p, p.parts[0], p.parts[0].features[1], 'Outer wall', 'feature');
  renameInPart(p, p.parts[0], p.parts[0].dimensions[0], 'Wall position', 'dimension');
  renameMate(p, p.mates[0], 'Bearing seat');
  assert.deepEqual(validateProject(p), []); assert.equal(mean(p), before);
  assert.ok(s.path.includes('Main housing.Wall position') && s.path.includes('Bearing seat'));
  assert.deepEqual(Object.keys(s.distributions), ['Main housing.Outer wall/size', 'Bearing seat', 'Main housing.Wall position']);
  assert.equal(p.parts[0].datums[0].feature, 'bore');
});
test('a joint of three parts keeps its path steps when a pattern is renamed', () => {
  const p = load('2-floating-pattern');
  for (const x of p.parts) { x.features = [{ id: 'edge', kind: 'plane' }]; x.dimensions = [{ id: 'x', type: 'linear', from: 'edge', to: 'holes', nominal: 15, basic: true }]; }
  p.parts.push({ ...structuredClone(p.parts[0]), id: 'plateC' }); p.mates[0].patterns.push('plateC.holes');
  p.stacks = [{ id: 's', direction: 'linear', start: { ref: 'plateA.edge' }, end: { ref: 'plateB.edge' } }];
  p.stacks[0].path = analyzeProject(p, { samples: 1 }).stacks[0]!.path;
  const before = mean(p);
  renameInPart(p, p.parts[0], p.parts[0].patterns[0], 'Bolt holes', 'feature'); renamePart(p, p.parts[1], 'Lower');
  assert.equal(mean(p), before); assert.ok(p.stacks[0].path.includes('joint:plateA.Bolt holes~Lower.holes'));
});
test('copies share a part and rename on their own', () => {
  const p = load('4-axial-stack'), before = mean(p);
  renamePart(p, p.parts[1], 'Ball bearing'); renameCopy(p, 'brg1', 'Left bearing');
  assert.equal(mean(p), before); assert.equal(p.mates[0].b, 'Left bearing.left');
  const q = load('2-floating-pattern'), id = addCopy(q, q.parts[0]);
  assert.equal(id, 'plateA 2'); assert.deepEqual(validateProject(q), []);
  removeCopy(q, id); assert.deepEqual(q.instances, []); assert.equal(q.mates.length, 1);
});
test('deleting removes what relied on the item, and nothing else', () => {
  const p = load('5-radial-stack');
  assert.deepEqual(removeFeature(p, p.parts[1], p.parts[1].features[1]), { mates: 1, stacks: 0, dimensions: 1 });
  assert.deepEqual(p.mates.map((m: any) => m.id), ['bearingInBore']);
  const q = load('4-axial-stack');
  assert.deepEqual(removePart(q, q.parts[1]), { mates: 3, stacks: 1, dimensions: 0 });
  assert.deepEqual(validateProject(q), []); assert.equal(q.instances.length, 0);
});
test('unfinished items are left out by name while the rest still calculates', () => {
  const p = load('5-radial-stack');
  p.parts[1].features[1].size = { min: null, max: 12 };
  const r = results(p);
  assert.deepEqual(r.result!.fits.map((f) => f.id), ['bearingInBore']); assert.equal(r.result!.stacks.length, 0);
  assert.equal(r.skipped[0]!.label, 'bearing, id'); assert.equal(r.skipped[0]!.path, 'project.parts[1].features[1].size.min'); assert.equal(r.skipped[0]!.message, 'is required');
  assert.ok(r.skipped.some((s) => /no radial path/.test(s.message)));
  assert.deepEqual(results(blank()).skipped, []);
});
test('no shape of unfinished draft makes evaluation throw', () => {
  const base = load('3-fixed-pattern'), junk = [undefined, null, '', 'x', -1, [], {}];
  const walk = (o: any, path: (string | number)[] = []): (string | number)[][] => (o && typeof o === 'object' ? Object.keys(o).flatMap((k) => [[...path, k], ...walk(o[k], [...path, k])]) : []);
  for (const src of [base, load('5-radial-stack'), load('7-mixed-units')]) for (const at of walk(src)) for (const j of junk) {
    const p = structuredClone(src); let o: any = p;
    for (const k of at.slice(0, -1)) o = o[k];
    o[at.at(-1)!] = j;
    assert.doesNotThrow(() => evaluate(p), `${at.join('.')} = ${JSON.stringify(j)}`);
  }
});
test('unique names count up', () => { assert.equal(unique('Hole', ['Hole', 'Hole 2']), 'Hole 3'); });
test('reachable features follow the stack direction', () => {
  const p = load('5-radial-stack'), edges = buildEdges(evaluate(p).model!);
  assert.equal(reachable(edges, 'radial', 'rotor.tip').size, 6);
  p.mates.pop();
  assert.deepEqual([...reachable(buildEdges(evaluate(p).model!), 'radial', 'rotor.tip')].sort(), ['rotor.shaft', 'rotor.tip']);
});

const why = (p: Draft, a: string, b: string) => { const m = evaluate(p).model!; return explainPaths(m, findPaths(buildEdges(m), 'linear', a, b)); };
/** A cover that seats on both a housing rim and a bearing. */
const cover = (depth: number): Draft => ({ schemaVersion: 1, name: 'c', units: 'mm', parts: [
  { id: 'housing', features: [{ id: 'floor', kind: 'plane' }, { id: 'rim', kind: 'plane' }], dimensions: [{ id: 'depth', type: 'linear', from: 'floor', to: 'rim', nominal: depth, upper: 0.05, lower: -0.05 }] },
  { id: 'bearing', features: [{ id: 'bottom', kind: 'plane' }, { id: 'top', kind: 'plane' }], dimensions: [{ id: 'width', type: 'linear', from: 'bottom', to: 'top', nominal: 8, upper: 0, lower: -0.12 }] },
  { id: 'cover', features: [{ id: 'under', kind: 'plane' }, { id: 'outer', kind: 'plane' }], dimensions: [{ id: 'thick', type: 'linear', from: 'under', to: 'outer', nominal: 5, upper: 0.1, lower: -0.1 }] }],
  mates: [{ id: 'seat', type: 'contact', a: 'housing.floor', b: 'bearing.bottom' }, { id: 'on rim', type: 'contact', a: 'housing.rim', b: 'cover.under' }, { id: 'on bearing', type: 'contact', a: 'bearing.top', b: 'cover.under' }] });
test('several paths are explained by what causes them', () => {
  assert.deepEqual(why(cover(8), 'housing.floor', 'cover.outer').map((r) => [r.kind, [...r.names].sort()]), [['contacts', ['on bearing', 'on rim', 'seat']]]);
  const p = load('4-axial-stack'), h = p.parts[0];
  h.features.push({ id: 'rib', kind: 'plane' });
  h.dimensions.push({ id: 'a', type: 'linear', from: 'shoulder', to: 'rib', nominal: 10, upper: 0, lower: 0 }, { id: 'b', type: 'linear', from: 'rib', to: 'face', nominal: 18.2, upper: 0, lower: 0 });
  assert.deepEqual(why(p, 'brg2.right', 'housing.face').map((r) => [r.kind, r.kind === 'dimensions' && r.part, [...r.names].sort()]), [['dimensions', 'housing', ['a', 'b', 'depth']]]);
  assert.deepEqual(why(load('4-axial-stack'), 'brg2.right', 'housing.face'), []);
});
test('a doubtful contact becomes a gap check with the right size', () => {
  const p = cover(8.2); p.stacks = [{ id: 's', direction: 'linear', start: { ref: 'housing.floor' }, end: { ref: 'cover.outer' }, path: ['seat', 'bearing.width', 'on bearing', 'cover.thick'] }];
  assert.equal(contactToGap(p, 'on bearing'), 1);
  assert.equal(p.mates.length, 2); assert.equal(p.stacks[0].path, undefined);
  const r = analyzeProject(p, { samples: 10 }).stacks;
  assert.deepEqual(r[0]!.otherPaths, []);
  // depth 8.2 +/-0.05 less width 7.94 +/-0.06
  assert.ok(Math.abs(r[1]!.worstCase.min - 0.15) < 1e-9 && Math.abs(r[1]!.worstCase.max - 0.37) < 1e-9); assert.equal(r[1]!.worstCase.pass, true);
});
