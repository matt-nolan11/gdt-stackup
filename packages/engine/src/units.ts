import type { Units } from './types.ts';
const MM: Record<Units, number> = { mm: 1, in: 25.4 };
export const toMm = (value: number, units: Units): number => value * MM[units];
/** Converts out of mm and clears binary rounding noise. */
export const fromMm = (mm: number, units: Units): number => {
  const v = Number((mm / MM[units]).toFixed(10));
  return v === 0 ? 0 : v;
};
/** Comparisons in mm treat differences below this as equal. */
export const EPS = 1e-7;
