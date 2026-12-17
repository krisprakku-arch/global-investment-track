import { test, expect } from 'bun:test';
import './macro.js';
const { creditRegime, percentileStatus, signal, change, pctChange, stats, percentile, at, windowed, inRecession, weekly } = globalThis.MacroDesk;
const pts = [['2026-01-01', 300], ['2026-01-15', 320], ['2026-02-01', 360], ['2026-02-14', 380]];

test('credit risk meter: below 400 bps is normal', () => {
  expect(creditRegime(380).key).toBe('normal');
  expect(creditRegime(399.9).key).toBe('normal');
});
test('credit risk meter: 400-499 bps is caution', () => {
  expect(creditRegime(400).key).toBe('caution');
  expect(creditRegime(499).key).toBe('caution');
});
test('credit risk meter: 500-699 bps is stress', () => {
  expect(creditRegime(500).key).toBe('stress');
  expect(creditRegime(699).key).toBe('stress');
});
test('credit risk meter: 700 bps and above is crisis', () => {
  expect(creditRegime(700).key).toBe('crisis');
  expect(creditRegime(1100).key).toBe('crisis');
});
test('credit risk meter never guesses without data', () => {
  expect(creditRegime(null).key).toBe('unknown');
  expect(creditRegime(NaN).key).toBe('unknown');
});
test('rating status uses 5-year percentile bands 60 and 85', () => {
  expect(percentileStatus(59).key).toBe('normal');
  expect(percentileStatus(60).key).toBe('caution');
  expect(percentileStatus(85).key).toBe('stress');
  expect(percentileStatus(null).key).toBe('unknown');
});
test('negative curve spread is inverted, Sahm 0.50 flags recession, positive stress index is tight', () => {
  expect(signal('T10Y2Y', -5).label).toBe('Inverted');
  expect(signal('T10Y2Y', 14).key).toBe('normal');
  expect(signal('SAHMREALTIME', 0.5).key).toBe('crisis');
  expect(signal('SAHMREALTIME', 0.49).key).toBe('normal');
  expect(signal('NFCI', 0.1).key).toBe('stress');
  expect(signal('NFCI', -0.4).key).toBe('normal');
  expect(signal('DGS10', 4)).toBeNull();
});
test('change compares the latest value with the observation on or before the lookback date', () => {
  expect(change(pts, 30)).toBe(60);          // 380 - 320 (2026-01-15)
  expect(pctChange(pts, 30)).toBeCloseTo(18.75, 2);
});
test('change is unknown when the lookback has no nearby observation', () => {
  expect(change(pts, 365)).toBeNull();
  expect(at([['2025-01-01', 1]], '2026-01-01')).toBeNull();
});
test('window stats and percentile use only the window', () => {
  expect(windowed(pts, 20).map(p => p[1])).toEqual([360, 380]);
  expect(stats(pts, 45)).toEqual({ avg: 340, high: 380, low: 300 });
  const many = Array.from({ length: 40 }, (_, i) => [`2026-01-${String(i % 28 + 1).padStart(2, '0')}`, i]).slice(0, 28);
  expect(percentile(many, 365)).toBe(100);
  expect(percentile(pts, 365)).toBeNull(); // too few observations to rank
});
test('recession spans cover the whole final month', () => {
  expect(inRecession('2020-04-28', [['2020-03-01', '2020-04-01']])).toBe(true);
  expect(inRecession('2020-05-01', [['2020-03-01', '2020-04-01']])).toBe(false);
});
test('long ranges keep one observation per week, the last one', () => {
  expect(weekly([['2026-12-07', 1], ['2026-12-09', 2], ['2026-12-11', 3], ['2026-12-14', 4]])).toEqual([['2026-12-11', 3], ['2026-12-14', 4]]);
});

const flat = (n, f) => Array.from({ length: n }, (_, i) => [new Date(Date.UTC(2025, 0, 1) + i * 7 * 86400000).toISOString().slice(0, 10), f(i)]);
test('inflation signal: up to 2.5% on target, up to 3.5% watch, above that over target', () => {
  expect(signal('CPI_YOY', 2.5).label).toBe('เข้าเป้าหมาย');
  expect(signal('COREPCE_YOY', 2.6).label).toBe('เฝ้าระวัง');
  expect(signal('CPI_YOY', 3.5).label).toBe('เฝ้าระวัง');
  expect(signal('CPI_YOY', 3.51).label).toBe('สูงกว่าเป้า');
});
test('labour signals: unemployment 4.2 / 4.8 and payrolls 150K / 50K', () => {
  expect(signal('UNRATE', 4.2).label).toBe('แข็งแกร่ง');
  expect(signal('UNRATE', 4.3).label).toBe('เฝ้าระวัง');
  expect(signal('UNRATE', 4.9).label).toBe('อ่อนแอ');
  expect(signal('PAYEMS_CHG', 151).label).toBe('แข็งแกร่ง');
  expect(signal('PAYEMS_CHG', 150).label).toBe('ชะลอตัว');
  expect(signal('PAYEMS_CHG', 50).label).toBe('ชะลอตัว');
  expect(signal('PAYEMS_CHG', 49).label).toBe('ซบเซา');
});
test('real yield: below 1% easy, 1-2% moderate, above 2% tight', () => {
  expect(signal('DFII10', 0.9).label).toBe('ผ่อนคลาย');
  expect(signal('DFII10', 2).label).toBe('ปานกลาง');
  expect(signal('DFII10', 2.1).label).toBe('ตึงตัว');
});
test('borrowing cost and rates rank against their own 5 years', () => {
  const rising = flat(60, i => i), falling = flat(60, i => 60 - i);
  expect(signal('BAMLC0A4CBBBEY', 59, rising).label).toBe('ตึงเครียด');
  expect(signal('BAMLC0A4CBBBEY', 1, falling).label).toBe('ปกติ');
  expect(signal('DGS10', 59, rising).label).toBe('ตึงตัว');
  expect(signal('DGS10', 1, falling).label).toBe('ผ่อนคลาย');
  expect(signal('FEDFUNDS', 30, flat(60, i => (i === 59 ? 30 : i))).label).toBe('ปานกลาง');
});
test('liquidity pools: 2% a year either way; drains: $50bn in 3 months either way', () => {
  expect(signal('NETLIQ', 102, flat(60, i => (i === 59 ? 102 : 100))).label).toBe('ผ่อนคลาย');
  expect(signal('WRESBAL', 98, flat(60, i => (i === 59 ? 98 : 100))).label).toBe('ตึงตัว');
  expect(signal('WALCL', 101, flat(60, i => (i === 59 ? 101 : 100))).label).toBe('ปกติ');
  expect(signal('WTREGEN', 850, flat(60, i => (i === 59 ? 850 : 800))).label).toBe('ตึงตัว');
  expect(signal('RRPONTSYD', 750, flat(60, i => (i === 59 ? 750 : 800))).label).toBe('ผ่อนคลาย');
  expect(signal('WTREGEN', 849, flat(60, i => (i === 59 ? 849 : 800))).label).toBe('ปกติ');
});
test('S&P 500: 10% below the 52-week high is a correction, 20% a bear market', () => {
  expect(signal('SP500', 95, flat(30, i => (i === 29 ? 95 : 100))).label).toBe('ปกติ');
  expect(signal('SP500', 90, flat(30, i => (i === 29 ? 90 : 100))).label).toBe('ปรับฐาน');
  expect(signal('SP500', 80, flat(30, i => (i === 29 ? 80 : 100))).label).toBe('ตลาดหมี');
});
test('signals that need history stay empty without it', () => {
  expect(signal('NETLIQ', 100)).toBeNull();
  expect(signal('SP500', 100, [])).toBeNull();
  expect(signal('BAMLH0A0HYM2EY', 8, pts)).toBeNull();
});
