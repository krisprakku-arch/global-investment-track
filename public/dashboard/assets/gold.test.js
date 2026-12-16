import { test, expect } from 'bun:test';
import './macro.js';
import './gold.js';
const { driver, bias, correlation } = globalThis.GoldDesk;

test('real yield: a 1-month fall of 10 bps or more supports gold, a rise of 10 bps or more pressures it', () => {
  expect(driver('DFII10', -0.10)).toBe(1);
  expect(driver('DFII10', 0.10)).toBe(-1);
  expect(driver('DFII10', 0.09)).toBe(0);
});
test('dollar: DXY down 0.5% or more supports gold, up 0.5% or more pressures it', () => {
  expect(driver('DXY', -0.5)).toBe(1);
  expect(driver('DXY', 0.5)).toBe(-1);
  expect(driver('DXY', -0.49)).toBe(0);
});
test('expected inflation: breakeven up 10 bps or more supports gold, down 10 bps or more pressures it', () => {
  expect(driver('T10YIE', 0.10)).toBe(1);
  expect(driver('T10YIE', -0.10)).toBe(-1);
  expect(driver('T10YIE', 0.05)).toBe(0);
});
test('drivers never guess without data', () => {
  expect(driver('DXY', null)).toBe(null);
  expect(driver('DFII10', NaN)).toBe(null);
});
test('overall view needs supporting drivers to outnumber pressuring ones by two', () => {
  expect(bias([1, 1, 0]).key).toBe('support');
  expect(bias([1, 1, 1]).key).toBe('support');
  expect(bias([-1, -1, 0]).key).toBe('pressure');
  expect(bias([1, -1, 1]).key).toBe('mixed');
  expect(bias([1, 0, 0]).key).toBe('mixed');
  expect(bias([null, null, null]).key).toBe('unknown');
});
test('correlation of weekly moves is +1 for a series moving with gold and -1 for one moving against it', () => {
  const day = i => new Date(Date.UTC(2026, 0, 2) + i * 7 * 86400000).toISOString().slice(0, 10);
  const moves = Array.from({ length: 30 }, (_, i) => (i % 3) - 1 + (i % 5) * 0.3);
  let g = 100, up = 50, down = 50;
  const gold = [], same = [], opposite = [];
  moves.forEach((m, i) => { g *= 1 + m / 100; up *= 1 + m / 100; down *= 1 - m / 100; gold.push([day(i), g]); same.push([day(i), up]); opposite.push([day(i), down]); });
  expect(correlation(gold, same)).toBeCloseTo(1, 5);
  expect(correlation(gold, opposite)).toBeLessThan(-0.99);
});
test('correlation is not reported from fewer than 20 shared weeks', () => {
  const pts = Array.from({ length: 10 }, (_, i) => [`2026-0${1 + Math.floor(i / 4)}-${String(2 + (i % 4) * 7).padStart(2, '0')}`, 100 + i]);
  expect(correlation(pts, pts)).toBe(null);
});
