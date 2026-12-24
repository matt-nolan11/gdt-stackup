import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { strFromU8, unzipSync } from 'fflate';
import { analyzeProject, SOURCES, sourcesMarkdown, type Project } from '@gdt-stackup/engine';
import { excelReport } from '../src/excel.ts';
import { pdfReport } from '../src/pdf.ts';

const load = (n: string): Project => JSON.parse(readFileSync(new URL(`../../../examples/${n}.json`, import.meta.url), 'utf8'));
const files = (p: Project) => Object.fromEntries(Object.entries(unzipSync(excelReport(analyzeProject(p, { samples: 100 })))).map(([k, v]) => [k, strFromU8(v)]));
const all = (f: Record<string, string>) => Object.values(f).join('\n');

test('every source has a standard, a stated check and https links', () => {
  for (const s of Object.values(SOURCES)) {
    assert.ok(s.standard && s.provides && s.checked && s.links.length, s.id);
    for (const l of s.links) { assert.equal(new URL(l.url).protocol, 'https:'); assert.ok(l.label && sourcesMarkdown().includes(l.url)); }
  }
});
test('results name the sources they used, and only those', () => {
  assert.deepEqual(analyzeProject(load('3-fixed-pattern')).sources, ['iso286', 'iso273', 'iso965', 'fastenerFormulas']);
  assert.deepEqual(analyzeProject(load('6-inch-fixed-pattern')).sources, ['iso286', 'b1828', 'b11', 'fastenerFormulas']);
  assert.deepEqual(analyzeProject(load('7-mixed-units')).sources, ['iso286', 'b41']);
  assert.deepEqual(analyzeProject(load('4-axial-stack')).sources, []);
  const h7 = analyzeProject(load('5-radial-stack')).stacks[0]!.contributors.find((c) => c.id === 'bearingInBore')!;
  assert.deepEqual([h7.tableSizes, h7.sources], [['28 H7'], ['iso286']]);
});
test('both reports link every source used', () => {
  for (const n of ['3-fixed-pattern', '7-mixed-units']) {
    const p = load(n), r = analyzeProject(p, { samples: 100 }), x = all(files(p)), pdf = new TextDecoder('latin1').decode(pdfReport(r));
    for (const id of r.sources) for (const l of SOURCES[id].links) { assert.ok(x.includes(l.url.replace(/&/g, '&amp;')), l.url); assert.ok(pdf.includes(l.url), l.url); }
  }
});
test('Excel uses live formulas and treats project text as text', () => {
  const p = load('4-axial-stack');
  p.name = '=HYPERLINK("x") <b>&'; p.stacks![0]!.name = "Gap: [A]/B's";
  const f = files(p);
  assert.match(f['xl/worksheets/sheet2.xml']!, /<f>SQRT\(SUMSQ\(F6:F9\)\)<\/f>/);
  assert.match(f['xl/worksheets/sheet1.xml']!, /<t xml:space="preserve">=HYPERLINK\(&quot;x&quot;\) &lt;b&gt;&amp;<\/t>/);
  assert.match(f['xl/workbook.xml']!, /name="Gap   A  B's"/);
});
test('a worst case with shared sizes is stored, not summed', () => {
  const p = load('4-axial-stack');
  p.instances = undefined as never; delete p.instances; p.mates = []; p.stacks = [{ id: 's', direction: 'linear', start: { ref: 'p.side' }, end: { ref: 'p.h', side: '-' } }];
  p.parts = [{ id: 'p', features: [{ id: 'side', kind: 'plane' }, { id: 'h', kind: 'hole', size: { min: 10, max: 10.4 }, position: { tolerance: 0.2, modifier: 'MMC' } }],
    dimensions: [{ id: 'x', type: 'linear', from: 'side', to: 'h', nominal: 20, basic: true, positionOf: 'to' }] }];
  assert.match(all(files(p)), /Worst case is a stored result here/);
});
test('a floating joint that passes only by sharing clearance says so', () => {
  const p = load('2-floating-pattern');
  assert.deepEqual(analyzeProject(p).patterns[0]!.warnings, []);
  p.parts[0]!.patterns![0]!.position.tolerance = 0.7;
  const j = analyzeProject(p).patterns[0]!;
  assert.equal(j.pass, true); assert.match(j.warnings[0]!, /plateA.holes uses more than its own clearance/);
});
