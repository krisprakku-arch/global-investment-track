import { test, expect } from 'bun:test';
import './macro.js';
import './fx.js';
const { dollarTrend } = globalThis.FxDesk;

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
