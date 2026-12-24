/** ISO 286-1 limits for common classes, sizes up to 500 mm (r, s: up to 180 mm). Values in micrometres. */
const STEPS = [3, 6, 10, 18, 30, 50, 80, 120, 180, 250, 315, 400, 500];
const IT: Record<number, number[]> = {
  5: [4, 5, 6, 8, 9, 11, 13, 15, 18, 20, 23, 25, 27],
  6: [6, 8, 9, 11, 13, 16, 19, 22, 25, 29, 32, 36, 40],
  7: [10, 12, 15, 18, 21, 25, 30, 35, 40, 46, 52, 57, 63],
  8: [14, 18, 22, 27, 33, 39, 46, 54, 63, 72, 81, 89, 97],
  9: [25, 30, 36, 43, 52, 62, 74, 87, 100, 115, 130, 140, 155],
  10: [40, 48, 58, 70, 84, 100, 120, 140, 160, 185, 210, 230, 250],
  11: [60, 75, 90, 110, 130, 160, 190, 220, 250, 290, 320, 360, 400],
  12: [100, 120, 150, 180, 210, 250, 300, 350, 400, 460, 520, 570, 630],
  13: [140, 180, 220, 270, 330, 390, 460, 540, 630, 720, 810, 890, 970],
  14: [250, 300, 360, 430, 520, 620, 740, 870, 1000, 1150, 1300, 1400, 1550],
};
/** Clearance letters: distance of the near limit from nominal. */
const CLEAR: Record<string, number[]> = {
  d: [20, 30, 40, 50, 65, 80, 100, 120, 145, 170, 190, 210, 230],
  e: [14, 20, 25, 32, 40, 50, 60, 72, 85, 100, 110, 125, 135],
  f: [6, 10, 13, 16, 20, 25, 30, 36, 43, 50, 56, 62, 68],
  g: [2, 4, 5, 6, 7, 9, 10, 12, 14, 15, 17, 18, 20],
  h: STEPS.map(() => 0),
};
/** Transition and interference letters: shaft lower deviation. */
const TIGHT: Record<string, number[]> = {
  k: [0, 1, 1, 1, 2, 2, 2, 3, 3, 4, 4, 4, 5],
  m: [2, 4, 6, 7, 8, 9, 11, 13, 15, 17, 20, 21, 23],
  n: [4, 8, 10, 12, 15, 17, 20, 23, 27, 31, 34, 37, 40],
  p: [6, 12, 15, 18, 22, 26, 32, 37, 43, 50, 56, 62, 68],
};
const SPLIT: Record<string, [number, number][]> = {
  r: [[3, 10], [6, 15], [10, 19], [18, 23], [30, 28], [50, 34], [65, 41], [80, 43], [100, 51], [120, 54], [140, 63], [160, 65], [180, 68]],
  s: [[3, 14], [6, 19], [10, 23], [18, 28], [30, 35], [50, 43], [65, 53], [80, 59], [100, 71], [120, 79], [140, 92], [160, 100], [180, 108]],
};

const step = (nominal: number): number => {
  const i = STEPS.findIndex((s) => nominal <= s + 1e-9);
  if (nominal <= 0 || i < 0) throw new Error(`ISO 286 classes cover sizes above 0 and up to 500 mm; got ${nominal} mm`);
  return i;
};

/** Standard tolerance width in mm. */
export function itGrade(nominal: number, grade: number): number {
  const row = IT[grade];
  if (!row) throw new Error(`IT${grade} is not supported (use IT5 to IT14)`);
  return row[step(nominal)]! / 1000;
}

function tightDeviation(letter: string, nominal: number): number {
  if (letter in SPLIT) {
    const hit = SPLIT[letter]!.find(([s]) => nominal <= s + 1e-9);
    if (!hit) throw new Error(`Class ${letter} is supported up to 180 mm`);
    return hit[1];
  }
  return TIGHT[letter]![step(nominal)]!;
}

/** Signed deviations in mm. Uppercase letters are holes, lowercase are shafts. */
export function isoDeviations(nominal: number, cls: string): { upper: number; lower: number } {
  const m = /^(JS|js|[D-HKMNPRS]|[d-hkmnprs])(\d{1,2})$/.exec(cls.trim());
  if (!m) throw new Error(`Unsupported ISO 286 class "${cls}" (letters d-h, js, k, m, n, p, r, s; grades 5-14)`);
  const letter = m[1]!, grade = Number(m[2]), low = letter.toLowerCase(), hole = letter !== low;
  const it = Math.round(itGrade(nominal, grade) * 1000), i = step(nominal);
  let upper: number, lower: number;
  if (low === 'js') { upper = it / 2; lower = -it / 2; }
  else if (low in CLEAR) {
    const d = CLEAR[low]![i]!;
    [upper, lower] = hole ? [d + it, d] : [-d, -d - it];
  } else if (!hole) {
    const ei = low === 'k' && grade > 7 ? 0 : tightDeviation(low, nominal);
    [upper, lower] = [ei + it, ei];
  } else {
    // Tight holes get the delta correction in fine grades above 3 mm.
    const limit = 'kmn'.includes(low) ? 8 : 7;
    if (grade > limit) throw new Error(`Class ${cls} is not supported (${letter} holes: grades 6 to ${limit})`);
    if (grade === 5) throw new Error(`Class ${cls} is not supported (${letter} holes start at grade 6)`);
    const delta = nominal > 3 ? it - IT[grade - 1]![i]! : 0;
    let es = -tightDeviation(low, nominal) + delta;
    if (cls.trim() === 'M6' && nominal > 250 && nominal <= 315) es = -9; // tabulated exception
    [upper, lower] = [es, es - it];
  }
  return { upper: upper / 1000 || 0, lower: lower / 1000 || 0 };
}
