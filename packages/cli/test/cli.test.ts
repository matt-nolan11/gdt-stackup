import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const example = (n: string) => path(`../../../examples/${n}.json`);
const gdt = (args: string[], input?: string) => spawnSync(process.execPath, [path('../src/main.ts'), ...args], { encoding: 'utf8', input });

test('run returns JSON and an exit code for scripts', () => {
  const ok = gdt(['run', example('4-axial-stack'), '--json', '--samples', '1000']);
  assert.equal(ok.status, 0); assert.equal(JSON.parse(ok.stdout).stacks[0].worstCase.min, 0.1);
  assert.equal(gdt(['run', example('3-fixed-pattern')]).status, 1);
});
test('reads standard input and rejects bad input with code 2', () => {
  assert.equal(gdt(['run', '-'], readFileSync(example('1-size-fits'), 'utf8')).status, 0);
  const bad = gdt(['run', '-'], '{}');
  assert.equal(bad.status, 2); assert.match(bad.stderr, /schemaVersion must be 1/);
  assert.equal(gdt(['run', 'missing.json']).status, 2); assert.equal(gdt(['nope']).status, 2);
});
test('paths and fasteners', () => {
  assert.match(gdt(['paths', example('5-radial-stack'), 'rotor.tip', 'housing.wall', '--radial']).stdout, /shaftInBearing > bearing.play/);
  assert.match(gdt(['fasteners', 'inch']).stdout, /1\/4-20/);
});
