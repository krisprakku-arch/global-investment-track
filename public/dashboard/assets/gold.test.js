import { test, expect } from 'bun:test';
import './macro.js';
import './gold.js';
const { driver, bias, correlation } = globalThis.GoldDesk;

test('country charts switch history without modifying the world aggregate or scoring holdings', () => {
  const china = { source: 'IMF International Liquidity', holdings: [['2026-09-30', 2409.6]], net: [['2026-09-30', 23]] };
  const poland = { source: 'IMF International Liquidity', holdings: [['2026-09-30', 672.9]], net: [['2026-09-30', 24.9]] };
  const first = globalThis.GoldDesk.countrySeries(china);
  const second = globalThis.GoldDesk.countrySeries(poland);
  expect(first.COUNTRY_TONNES.points).toEqual(china.holdings);
  expect(second.COUNTRY_TONNES.points).toEqual(poland.holdings);
  expect(second.COUNTRY_NET.points).toEqual(poland.net);
  expect(second.COUNTRY_NET.freq).toBe('M');
  expect(first.COUNTRY_TONNES.source).toBe('IMF International Liquidity');
  expect(Object.keys(second).sort()).toEqual(['COUNTRY_NET', 'COUNTRY_TONNES']);
  expect(driver('COUNTRY_NET', 23)).toBe(null);
});
test('country charts preserve missing monthly changes and clear history when unavailable', () => {
  const out = globalThis.GoldDesk.countrySeries({ net: [['2026-03-31', null]], holdings: [['2026-03-31', 2000]] });
  expect(out.COUNTRY_NET.points).toEqual([['2026-03-31', null]]);
  expect(globalThis.GoldDesk.countrySeries(null).COUNTRY_TONNES.points).toEqual([]);
});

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
