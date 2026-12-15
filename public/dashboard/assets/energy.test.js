import { test, expect } from 'bun:test';
import './macro.js';
import './energy.js';
const { marginStatus, ytd, yearStart, seasonalAverage, vsSeasonal } = globalThis.EnergyDesk;

test('refining margin status uses 5-year percentile bands 15, 60 and 85', () => {
  expect(marginStatus(15).key).toBe('low');
  expect(marginStatus(16).key).toBe('normal');
  expect(marginStatus(59).key).toBe('normal');
  expect(marginStatus(60).key).toBe('above');
  expect(marginStatus(84).key).toBe('above');
  expect(marginStatus(85).key).toBe('high');
});
test('refining margin status never guesses without data', () => {
  expect(marginStatus(null).key).toBe('unknown');
  expect(marginStatus(NaN).key).toBe('unknown');
});
test('year-to-date change starts from the last reading of the previous year', () => {
  const pts = [['2025-12-30', 70], ['2025-12-31', 80], ['2026-01-02', 82], ['2026-12-15', 100]];
  expect(yearStart(pts)).toEqual(['2025-12-31', 80]);
  expect(ytd(pts, true)).toBeCloseTo(25, 6);
  expect(ytd(pts, false)).toBe(20);
});
test('year-to-date change is unknown without a reading near the previous year end', () => {
  expect(ytd([['2025-06-01', 80], ['2026-12-15', 100]], true)).toBeNull();
  expect(ytd([], true)).toBeNull();
});
test('5-year average uses the same week of each of the previous five years', () => {
  const pts = [['2021-12-03', 400], ['2022-12-02', 410], ['2023-12-01', 420], ['2024-11-29', 430], ['2025-11-28', 440], ['2026-06-05', 999], ['2026-12-04', 441]];
  expect(seasonalAverage(pts)).toBe(420);
  expect(vsSeasonal(pts)).toBeCloseTo(5, 6);
});
test('5-year average is unknown when any of the five years is missing', () => {
  const pts = [['2022-12-02', 410], ['2023-12-01', 420], ['2024-11-29', 430], ['2025-12-05', 440], ['2026-12-04', 441]];
  expect(seasonalAverage(pts)).toBeNull();
  expect(vsSeasonal(pts)).toBeNull();
});
