import { test, expect } from 'bun:test';
import './theme.js';
const { pick } = globalThis.DashTheme;

test('without a saved choice, 06:00-17:59 is day mode', () => {
  expect(pick(null, 6)).toBe('light');
  expect(pick(null, 12)).toBe('light');
  expect(pick(null, 17)).toBe('light');
});
test('without a saved choice, 18:00-05:59 is night mode', () => {
  expect(pick(null, 18)).toBe('dark');
  expect(pick(null, 0)).toBe('dark');
  expect(pick(null, 5)).toBe('dark');
});
test('a saved choice wins over the clock', () => {
  expect(pick('dark', 12)).toBe('dark');
  expect(pick('light', 23)).toBe('light');
  expect(pick('garbage', 23)).toBe('dark');
});
