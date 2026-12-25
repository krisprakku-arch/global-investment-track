import { test, expect } from 'bun:test';
import './news.js';
const { ago, safeLink, usable, itemHTML, thaiDate, briefing, briefingHTML } = globalThis.NewsDesk;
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
const digest = (over = {}) => ({ by: 'DeepSeek', session: 'evening', date: '2026-12-23', slot: '2026-12-23-evening',
  sections: [{ title: 'ตลาดเอเชียและไทยวันนี้', text: 'Hang Seng +1.72% ขณะที่ Nikkei 225 -1.34%' }, { title: 'สินทรัพย์อื่น', text: 'Brent -4.47%' }],
  pointsTitle: 'ปัจจัยเอเชีย', points: ['ตลาดรอตัวเลขเงินเฟ้อ'], ...over });
test('the briefing shows its round and date, and only when it is complete and beside headlines', () => {
  const b = briefing({ items: [item()], digest: digest() });
  expect(b.title).toBe('สรุปภาวะตลาด · รอบเย็น 17:00 น. · 23 ธ.ค.');
  expect([b.sections.length, b.points, b.pointsTitle, b.by]).toEqual([2, ['ตลาดรอตัวเลขเงินเฟ้อ'], 'ปัจจัยเอเชีย', 'DeepSeek']);
  expect(briefing({ items: [item()], digest: digest({ session: 'morning', date: 'soon' }) }).title).toBe('สรุปภาวะตลาด · รอบเช้า 08:00 น.');
  expect(briefing({ items: [item()], digest: digest({ points: ['a', ' ', 5, null, 'b', 'c', 'd'] }) }).points).toEqual(['a', 'b', 'c', 'd']);
  for (const bad of [digest({ session: 'noon' }), digest({ points: [] }), digest({ sections: [digest().sections[0]] }),
    digest({ sections: 'x' }), { points: [{ tag: 'fed', text: 'รูปแบบเก่า' }] }, null]) {
    expect(briefing({ items: [item()], digest: bad })).toBeNull();
  }
  expect(briefing({ items: [], digest: digest() }).points).toEqual(['ตลาดรอตัวเลขเงินเฟ้อ']);
  expect(thaiDate('2026-01-05')).toBe('5 ม.ค.');
  expect(thaiDate('2026-13-05')).toBe('');
});
test('briefing text is shown as text with rises and falls marked, never as markup', () => {
  const html = briefingHTML(briefing({ items: [item()], digest: digest({ points: ['<script>alert(1)</script> US 10Y -1 bp'] }) }));
  expect(html).not.toContain('<script');
  expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  expect(html).toContain('<span class="news-up">+1.72%</span>');
  expect(html).toContain('<span class="news-down">-1.34%</span>');
  expect(html).toContain('<span class="news-down">-1 bp</span>');
  expect(html).toContain('<h4>ตลาดเอเชียและไทยวันนี้</h4>');
});

test('up to nine drivers and their safe source links remain visible', () => {
  const points = Array.from({ length: 10 }, (_, i) => `ประเด็นสำคัญ ${i}`);
  const b = briefing({ items: [item()], digest: digest({ points, generated: '2026-12-23T09:48:00Z',
    pointSources: [[{source: 'cnbc.com', link: 'https://www.cnbc.com/story'},
      {source: 'invalid', link: 'javascript:alert(1)'}]] }) });
  expect(b.points.length).toBe(9);
  expect(b.generated).toBe('16:48');
  expect(briefingHTML(b)).toContain('https://www.cnbc.com/story');
  expect(briefingHTML(b)).not.toContain('javascript:');
});

const wrap = (over = {}) => ({ by: 'DeepSeek', session: 'evening', date: '2026-12-25', slot: '2026-12-25-evening', format: 2,
  generated: '2026-12-25T09:48:00Z',
  overview: { title: 'ภาพรวมตลาดหุ้นเอเชียวันนี้', text: 'ตลาดเอเชียปิดผสม โดย Hang Seng +1.72%' },
  indices: { title: 'รายดัชนีวันนี้', rows: [
    { name: 'SET', level: '1,436.03', change: '-1.33%', closed: true, range: { high: '1,444.06', low: '1,433.21' }, text: 'กลุ่มพลังงาน<b>กดดัน' },
    { name: 'CSI 300', level: '3,989.75', change: '0.00%', closed: true },
    { name: 'STOXX 600', level: '658.62', change: '+0.23%', closed: false, text: 'ยังซื้อขายอยู่' },
    { name: 'KOSPI', level: '', change: '-5.36%' }] },
  blocks: [{ key: 'gold', title: 'ทองคำ', lines: ['ราคาสปอตโลก 3,732.00 ดอลลาร์ต่อออนซ์ -0.35%'], text: 'ถูกกดดันจากดอลลาร์' },
    { key: 'oil', title: 'น้ำมัน', lines: [] }],
  outlook: { title: 'แนวโน้มตลาดสหรัฐฯ คืนนี้', text: 'S&P 500 -2.91% ในวันก่อน' },
  watch: { title: 'สิ่งที่นักลงทุนต้องเตรียม', text: 'ติดตามถ้อยแถลงของเจ้าหน้าที่ Fed' },
  sources: [{ source: 'CNBC', link: 'https://www.cnbc.com/a' }, { source: 'CNBC', link: 'https://www.cnbc.com/b' },
    { source: 'Bangkok Post', link: 'https://www.bangkokpost.com/c' }, { source: 'bad', link: 'javascript:alert(1)' }], ...over });
test('the market wrap is titled with its round and full Thai date', () => {
  expect(briefing({ digest: wrap() }).title).toBe('สรุปตลาดบ่าย · วันศุกร์ที่ 25 ธันวาคม 2569');
  expect(briefing({ digest: wrap({ session: 'morning', date: '2026-02-31' }) }).title).toBe('สรุปตลาดเช้า');
  expect(briefing({ digest: wrap() }).generated).toBe('16:48');
  for (const bad of [wrap({ overview: null }), wrap({ outlook: { title: 'x', text: ' ' } }), wrap({ watch: 5 }), wrap({ indices: { rows: [] } })]) {
    expect(briefing({ digest: bad })).toBeNull();
  }
});
test('index rows show the supplied figures, direction and whether the market has closed', () => {
  const html = briefingHTML(briefing({ digest: wrap() }));
  expect(html).toContain('🔻</span> <strong>SET</strong> ปิดที่ 1,436.03 จุด <span class="news-down">-1.33%</span>');
  expect(html).toContain('กลุ่มพลังงาน&lt;b&gt;กดดัน (สูงสุด 1,444.06 ต่ำสุด 1,433.21 จุด)');
  expect(html).toContain('➡️</span> <strong>CSI 300</strong> ปิดที่ 3,989.75 จุด <span class="news-flat">0.00%</span>');
  expect(html).toContain('🔺</span> <strong>STOXX 600</strong> ล่าสุด 658.62 จุด <span class="news-up">+0.23%</span>');
  expect(html).not.toContain('KOSPI');                       // a row without its level is left out
  expect(html).toContain('ราคาสปอตโลก 3,732.00 ดอลลาร์ต่อออนซ์ <span class="news-down">-0.35%</span>');
  expect(html).not.toContain('น้ำมัน');                        // a block without figures is left out
  expect(html.indexOf('ภาพรวมตลาดหุ้นเอเชียวันนี้')).toBeLessThan(html.indexOf('รายดัชนีวันนี้'));
  expect(html.indexOf('ทองคำ')).toBeLessThan(html.indexOf('แนวโน้มตลาดสหรัฐฯ คืนนี้'));
  expect(html.indexOf('แนวโน้มตลาดสหรัฐฯ คืนนี้')).toBeLessThan(html.indexOf('สิ่งที่นักลงทุนต้องเตรียม'));
});
test('sources are grouped by outlet with safe links only', () => {
  const html = briefingHTML(briefing({ digest: wrap() }));
  expect(html).toContain('CNBC <a href="https://www.cnbc.com/a"');
  expect(html).toContain('>[2]</a>');
  expect(html).toContain('<a href="https://www.bangkokpost.com/c" target="_blank" rel="noopener noreferrer">Bangkok Post</a>');
  expect(html).not.toContain('javascript:');
  expect(briefingHTML(briefing({ digest: wrap({ sources: [] }) }))).not.toContain('แหล่งอ้างอิงข่าว');
});
