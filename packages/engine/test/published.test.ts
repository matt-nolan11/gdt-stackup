/** Library values checked against published tables. Sources are listed in README.md. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { b41Classes, b41Deviations, findFastener, isoDeviations } from '../src/index.ts';

const rows = (s: string) => s.trim().split('\n').map((l) => l.trim().split(/\s+/));
const same = (a: number, b: number, tol: number, msg: string) => assert.ok(Math.abs(a - b) <= tol, `${msg}: expected ${b}, got ${a}`);

test('metric 6g minimum major diameters', () => {
  for (const [d, min] of rows(`
    M1.6 1.496\n M2 1.886\n M2.5 2.380\n M3 2.874\n M3.5 3.354\n M4 3.838\n M5 4.826\n M6 5.794\n M8 7.760\n M10 9.732\n M12 11.701\n M14 13.682
    M16 15.682\n M18 17.623\n M20 19.623\n M22 21.623\n M24 23.577\n M27 26.577\n M30 29.522\n M8x1 7.794\n M10x1.25 9.760\n M12x1.25 11.760
    M14x1.5 13.732\n M16x1.5 15.732\n M18x1.5 17.732\n M20x1.5 19.732\n M22x1.5 21.732\n M24x2 23.682\n M27x2 26.682\n M30x2 29.682`))
    same(findFastener(d!)!.min, Number(min), 1e-9, d!);
});

test('inch class 2A minimum major diameters', () => {
  const wrong: string[] = [];
  for (const [d, min] of rows(`
    #0-80 .0563\n #1-64 .0686\n #1-72 .0689\n #2-56 .0813\n #2-64 .0816\n #3-48 .0938\n #3-56 .0942\n #4-40 .1061\n #4-48 .1068\n #5-40 .1191\n #5-44 .1195
    #6-32 .1312\n #6-40 .1321\n #8-32 .1571\n #8-36 .1577\n #10-24 .1818\n #10-32 .1831\n 1/4-20 .2408\n 1/4-28 .2425\n 5/16-18 .3026\n 5/16-24 .3042
    3/8-16 .3643\n 3/8-24 .3667\n 7/16-14 .4258\n 7/16-20 .4281\n 1/2-13 .4876\n 1/2-20 .4906\n 9/16-12 .5495\n 9/16-18 .5524\n 5/8-11 .6113\n 5/8-18 .6149
    3/4-10 .7353\n 3/4-16 .7391\n 7/8-9 .8592\n 7/8-14 .8631\n 1-8 .9830\n 1-12 .9868\n 1-1/8-7 1.1064\n 1-1/8-12 1.1118\n 1-1/4-7 1.2314\n 1-1/4-12 1.2368
    1-3/8-6 1.3544\n 1-3/8-12 1.3617\n 1-1/2-6 1.4794\n 1-1/2-12 1.4867`))
    if (Math.abs(findFastener(d!)!.min - Number(min)) > 1e-9) wrong.push(`${d}: expected ${min}, got ${findFastener(d!)!.min}`);
  assert.deepEqual(wrong, []);
});

test('dowel pin diameters', () => {
  for (const [d, lo, hi] of rows(`1 .002 .008\n 3 .002 .008\n 5 .004 .012\n 6 .004 .012\n 8 .006 .015\n 10 .006 .015\n 12 .007 .018\n 20 .008 .021`)) {
    const f = findFastener(`DOWEL ${d}`)!;
    same(f.min, Number(d) + Number(lo), 1e-9, d!); same(f.max, Number(d) + Number(hi), 1e-9, d!);
  }
  for (const [d, lo, hi] of rows(`1/16 .0626 .0628\n 3/16 .1876 .1878\n 1/4 .2501 .2503\n 5/16 .3126 .3128\n 3/8 .3751 .3753`)) {
    const f = findFastener(`DOWEL ${d}`)!;
    same(f.min, Number(lo), 1e-9, d!); same(f.max, Number(hi), 1e-9, d!);
  }
});

test('ISO 286 limits, 3 to 40 mm', () => {
  // The source page reads -6 for K6 at 6-10 mm. That contradicts its own IT6 width of 9, so -7 is used here.
  const sizes = [5, 8, 15, 25, 35];
  for (const [cls, ...v] of rows(`
    f7 -10/-22 -13/-28 -16/-34 -20/-41 -25/-50\n g6 -4/-12 -5/-14 -6/-17 -7/-20 -9/-25\n h7 0/-12 0/-15 0/-18 0/-21 0/-25\n k6 9/1 10/1 12/1 15/2 18/2
    m6 12/4 15/6 18/7 21/8 25/9\n n6 16/8 19/10 23/12 28/15 33/17\n p6 20/12 24/15 29/18 35/22 42/26\n r6 23/15 28/19 34/23 41/28 50/34
    H7 12/0 15/0 18/0 21/0 25/0\n H8 18/0 22/0 27/0 33/0 39/0\n F8 28/10 35/13 43/16 53/20 64/25\n K6 2/-6 2/-7 2/-9 2/-11 3/-13\n K7 3/-9 5/-10 6/-12 6/-15 7/-18
    M6 -1/-9 -3/-12 -4/-15 -4/-17 -4/-20\n M7 0/-12 0/-15 0/-18 0/-21 0/-25\n N7 -4/-16 -4/-19 -5/-23 -7/-28 -8/-33\n P7 -8/-20 -9/-24 -11/-29 -14/-35 -17/-42
    R7 -11/-23 -13/-28 -16/-34 -20/-41 -25/-50`))
    v.forEach((pair, i) => {
      const [up, lo] = pair.split('/').map(Number), d = isoDeviations(sizes[i]!, cls!);
      same(d.upper * 1000, up!, 1e-9, `${sizes[i]} ${cls} upper`); same(d.lower * 1000, lo!, 1e-9, `${sizes[i]} ${cls} lower`);
    });
});

test('ANSI B4.1 RC3 limits and clearances at 1 in', () => {
  const sizes = [0.1, 0.2, 0.3, 0.5, 1, 1.5, 2.5, 4, 6, 8, 11, 14, 17];
  rows(`.4 -.3 -.55\n .5 -.4 -.7\n .6 -.5 -.9\n .7 -.6 -1\n .8 -.8 -1.3\n 1 -1 -1.6\n 1.2 -1.2 -1.9\n 1.4 -1.4 -2.3\n 1.6 -1.6 -2.6\n 1.8 -2 -3.2\n 2 -2.5 -3.7\n 2.2 -3 -4.4\n 2.5 -4 -5.6`)
    .forEach(([hole, up, lo], i) => {
      const s = b41Deviations(sizes[i]!, 'RC3', false);
      same(b41Deviations(sizes[i]!, 'RC3', true).upper * 1000, Number(hole), 1e-9, `hole ${sizes[i]}`);
      same(s.upper * 1000, Number(up), 1e-9, `shaft ${sizes[i]}`); same(s.lower * 1000, Number(lo), 1e-9, `shaft ${sizes[i]}`);
    });
  for (const [cls, min, max] of rows(`RC3 .8 2.1\n RC5 1.6 3.6\n RC6 1.6 4.8\n RC8 4.5 10\n RC9 7 15.5`)) {
    const h = b41Deviations(1, cls!, true), s = b41Deviations(1, cls!, false);
    same((h.lower - s.upper) * 1000, Number(min), 1e-9, cls!); same((h.upper - s.lower) * 1000, Number(max), 1e-9, cls!);
  }
});

test('ANSI B4.1 covers all 34 classes, with sound bands and a clear error for gaps', () => {
  assert.equal(b41Classes().length, 34);
  for (const c of b41Classes()) {
    const h = b41Deviations(1, c, true), s = b41Deviations(1, c, false);
    assert.ok(h.upper > h.lower && s.upper > s.lower, c);
    if (/^(RC|LC)/.test(c)) assert.ok(s.upper <= 0, c);
    if (/^(LN|FN)/.test(c)) assert.ok(s.lower >= h.upper - 1e-12, c);
  }
  assert.throws(() => b41Deviations(2.5, 'LC6', true), /no listed limits/); assert.throws(() => b41Deviations(1, 'RC12', true), /Unknown/);
});
