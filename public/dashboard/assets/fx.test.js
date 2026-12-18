import { test, expect } from 'bun:test';
import './macro.js';
import './fx.js';
const { dollarTrend, driver, bias } = globalThis.FxDesk;

test('dollar trend: a 1-month rise of 0.5% or more is strengthening', () => {
  expect(dollarTrend(0.5).key).toBe('strong');
  expect(dollarTrend(3).key).toBe('strong');
});
test('dollar trend: a 1-month fall of 0.5% or more is weakening', () => {
  expect(dollarTrend(-0.5).key).toBe('weak');
  expect(dollarTrend(-4).key).toBe('weak');
});
test('dollar trend: moves under 0.5% are flat', () => {
  expect(dollarTrend(0.49).key).toBe('flat');
  expect(dollarTrend(-0.49).key).toBe('flat');
  expect(dollarTrend(0).key).toBe('flat');
});
test('dollar trend never guesses without data', () => {
  expect(dollarTrend(null).key).toBe('unknown');
  expect(dollarTrend(NaN).key).toBe('unknown');
});

test('2-year and real yields support the dollar when up 10 bps in a month and pressure it when down 10 bps', () => {
  for (const id of ['DGS2', 'DFII10']) {
    expect(driver(id, 4, 0.10)).toBe(1);
    expect(driver(id, 4, -0.10)).toBe(-1);
    expect(driver(id, 4, 0.099)).toBe(0);
    expect(driver(id, 4, -0.099)).toBe(0);
    expect(driver(id, 4, null)).toBeNull();
  }
});

test('payrolls of at least 150K support the dollar; slower or negative hiring pressures it', () => {
  expect(driver('PAYEMS_CHG', 150)).toBe(1);
  expect(driver('PAYEMS_CHG', 149)).toBe(-1);
  expect(driver('PAYEMS_CHG', -6)).toBe(-1);
  expect(driver('PAYEMS_CHG', null)).toBeNull();
});

test('net liquidity contraction of 1% supports the dollar and expansion of 1% pressures it', () => {
  expect(driver('NETLIQ', 5000, -1)).toBe(1);
  expect(driver('NETLIQ', 5000, 1)).toBe(-1);
  expect(driver('NETLIQ', 5000, -0.99)).toBe(0);
  expect(driver('NETLIQ', 5000, 0.99)).toBe(0);
  expect(driver('NETLIQ', 5000, null)).toBeNull();
});

test('CPI above 3% supports the dollar; at or below 3%, easing inflation pressures it', () => {
  expect(driver('CPI_YOY', 3.01, -0.2)).toBe(1);
  expect(driver('CPI_YOY', 3.0, -0.01)).toBe(-1);
  expect(driver('CPI_YOY', 2.8, -0.1)).toBe(-1);
  expect(driver('CPI_YOY', 2.5, 0.1)).toBe(-1);
  expect(driver('CPI_YOY', 2.8, 0.1)).toBe(0);
  expect(driver('CPI_YOY', 2.8, null)).toBe(0);
  expect(driver('CPI_YOY', null, -0.1)).toBeNull();
});

test('overall dollar view needs one side to lead by two drivers and ignores missing ones', () => {
  expect(bias([1, 1, 0, 0, 0]).key).toBe('support');
  expect(bias([-1, -1, 0, null, 0]).key).toBe('pressure');
  expect(bias([1, -1, 1, 0, 0]).key).toBe('mixed');
  expect(bias([null, null]).key).toBe('unknown');
});
