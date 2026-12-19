import { test, expect } from 'bun:test';
import './news.js';
const { ago, safeLink, usable, itemHTML } = globalThis.NewsDesk;
const NOW = Date.parse('2026-12-19T06:00:00Z');
const item = (over = {}) => ({ title: 'Stocks rally', link: 'https://www.cnbc.com/a.html', source: 'CNBC', published: '2026-12-19T04:00:00Z', tag: 'stocks', ...over });

test('age is shown in whole minutes, hours or days, rounded down', () => {
  expect(ago('2026-12-19T05:59:40Z', NOW)).toBe('เมื่อสักครู่');
  expect(ago('2026-12-19T05:15:00Z', NOW)).toBe('45 นาทีที่แล้ว');
  expect(ago('2026-12-19T04:00:00Z', NOW)).toBe('2 ชม. ที่แล้ว');
  expect(ago('2026-12-18T06:00:00Z', NOW)).toBe('1 วันที่แล้ว');
  expect(ago('2026-12-16T07:00:00Z', NOW)).toBe('2 วันที่แล้ว');
  expect(ago('not a date', NOW)).toBe('');
});
test('only https links are opened', () => {
  expect(safeLink('https://www.cnbc.com/a.html')).toBe('https://www.cnbc.com/a.html');
  expect(safeLink('http://www.cnbc.com/a.html')).toBeNull();
  expect(safeLink('javascript:alert(1)')).toBeNull();
  expect(safeLink('')).toBeNull();
});
test('incomplete entries are left out and at most six are shown', () => {
  const data = { items: [item(), item({ title: ' ' }), item({ link: 'javascript:alert(1)' }), item({ source: '' }), item({ published: 'soon' }), null] };
  expect(usable(data).length).toBe(1);
  expect(usable({ items: Array.from({ length: 9 }, () => item()) }).length).toBe(6);
  expect(usable(null)).toEqual([]);
  expect(usable({ items: 'x' })).toEqual([]);
});
test('a headline is shown as text, never as markup', () => {
  const html = itemHTML(item({ title: '<img src=x onerror=alert(1)> "Stocks"' }), NOW);
  expect(html).not.toContain('<img');
  expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &quot;Stocks&quot;');
  expect(html).toContain('rel="noopener noreferrer"');
  expect(html).toContain('งบการเงิน / ตลาดหุ้น');
});
