import { test, expect } from 'bun:test';
import './macro.js';
import './sectors.js';
const { gap, premium, gapSeries, ranked } = globalThis.SectorDesk;

test('gap is the sector yield minus the 10-year Treasury yield, in percentage points', () => {
  expect(gap(7.5, 4.25)).toBeCloseTo(3.25);
  expect(gap(0.55, 4.25)).toBeCloseTo(-3.7);
});
test('a yield above the 10-year line is a premium, below it is not', () => {
  expect(premium(gap(7.5, 4.25)).key).toBe('above');
  expect(premium(gap(0.55, 4.25)).key).toBe('below');
  expect(premium(0).key).toBe('equal');
});
test('no comparison is made up when either yield is missing', () => {
  expect(gap(null, 4.25)).toBeNull();
  expect(gap(3, undefined)).toBeNull();
  expect(premium(null).key).toBe('unknown');
});
test('history compares each day with the Treasury yield of that day, and skips days without one', () => {
  const sector = [['2026-01-02', 3], ['2026-01-05', 3.1], ['2026-03-02', 3.2]];
  const bonds = [['2026-01-02', 4], ['2026-01-06', 4.5]];
  expect(gapSeries(sector, bonds)).toEqual([['2026-01-02', -1], ['2026-01-05', -0.9]]); // 2 March has no bond yield within 10 days
});
test('sectors rank from the highest yield to the lowest, with missing values last', () => {
  expect(ranked([{ id: 'A', value: 1 }, { id: 'B', value: null }, { id: 'C', value: 3 }]).map(r => r.id)).toEqual(['C', 'A', 'B']);
});
