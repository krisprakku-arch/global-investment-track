(function () {
  'use strict';
  const M = globalThis.MacroDesk;
  const { PERIODS, clean, last, at, windowed, change, pctChange, stats, weekly } = M;
  const isNum = n => typeof n === 'number' && Number.isFinite(n);
  const DAY = 86400000;
  // Effect of one driver's 1-month move on gold: 1 = supports, -1 = pressures, 0 = neutral, null = no data.
  // Real yield and breakeven moves are in percentage points (0.10 = 10 bps); DXY is a % change.
  const RULES = { DFII10: { step: 0.10, sign: -1 }, DXY: { step: 0.5, sign: -1 }, T10YIE: { step: 0.10, sign: 1 } };
  function driver(id, move) {
    const rule = RULES[id];
    if (!rule || !isNum(move)) return null;
    const m = Math.round(move * 1e6) / 1e6;
    return m >= rule.step ? rule.sign : m <= -rule.step ? -rule.sign : 0;
  }
  function bias(scores) {
    const known = scores.filter(isNum);
    if (!known.length) return { key: 'unknown', label: 'ไม่มีข้อมูล', en: 'No data' };
    const sum = known.reduce((a, b) => a + b, 0);
    if (sum >= 2) return { key: 'support', label: 'ปัจจัยหนุนทองคำ', en: 'Drivers supportive' };
    if (sum <= -2) return { key: 'pressure', label: 'ปัจจัยกดดันทองคำ', en: 'Drivers under pressure' };
    return { key: 'mixed', label: 'ปัจจัยผสม', en: 'Mixed drivers' };
  }
  // Pearson correlation of week-on-week moves over the latest `weeks` shared weeks: gold in %, the other series
  // in % or, for rates (`diff`), in points. Weekly moves avoid one-day date mismatches between sources.
  function correlation(gold, other, { weeks = 52, diff = false } = {}) {
    const key = p => Math.floor((Date.parse(p[0]) / DAY + 3) / 7);
    const a = new Map(clean(gold).map(p => [key(p), p[1]])), b = new Map(clean(other).map(p => [key(p), p[1]]));
    const shared = [...a.keys()].filter(k => b.has(k)).sort((x, y) => x - y).slice(-(weeks + 1));
    const xs = [], ys = [];
    for (let i = 1; i < shared.length; i++) {
      const w = shared[i], prev = shared[i - 1];
      if (w - prev !== 1 || !a.get(prev) || (!diff && !b.get(prev))) continue;
      xs.push(a.get(w) / a.get(prev) - 1);
      ys.push(diff ? b.get(w) - b.get(prev) : b.get(w) / b.get(prev) - 1);
    }
    if (xs.length < 20) return null;
    const mean = v => v.reduce((s, n) => s + n, 0) / v.length, mx = mean(xs), my = mean(ys);
    let sxy = 0, sxx = 0, syy = 0;
    xs.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; syy += (ys[i] - my) ** 2; });
    return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
  }
  function countrySeries(c) {
    return { COUNTRY_NET: { points: c?.net || [], source: c?.source, freq: 'M' },
      COUNTRY_TONNES: { points: c?.holdings || [], source: c?.source, freq: 'M' } };
  }
  globalThis.GoldDesk = { driver, bias, correlation, countrySeries };
  if (typeof document === 'undefined') return;

  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const signed = (v, text) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${text}`;
  const thDate = d => { const [y, m, dd] = d.split('-'); return `${Number(dd)}/${Number(m)}/${y}`; };
  const num = (v, digits) => v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  // kind: usd / thb prices, rate (% level, moves in bps), bn (USD bn), t (tonnes, moves in tonnes), plain index or ratio.
  const META = {
    XAUUSD: { th: 'ทองคำ Spot (ดอลลาร์ต่อออนซ์)', short: 'ทองคำ', color: '--m-yellow', kind: 'usd' },
    GOLD_THB: { th: 'ทองคำแท่ง 96.5% (บาทต่อบาททอง ค่าประมาณ)', short: 'ทองคำแท่งไทย', color: '--m-orange', kind: 'thb' },
    XAGUSD: { th: 'เงิน Spot (ดอลลาร์ต่อออนซ์)', short: 'เงิน', color: '--m-blue', kind: 'usd' },
    GOLD_SILVER: { th: 'อัตราส่วนทองคำต่อเงิน', short: 'ทองคำ/เงิน', color: '--m-purple' },
    DFII10: { th: 'ดอกเบี้ยแท้จริงสหรัฐฯ 10 ปี (TIPS)', short: 'ดอกเบี้ยแท้จริง', color: '--m-purple', kind: 'rate' },
    T10YIE: { th: 'เงินเฟ้อคาดการณ์ 10 ปี (Breakeven)', short: 'เงินเฟ้อคาดการณ์', color: '--m-red', kind: 'rate' },
    DGS10: { th: 'พันธบัตรสหรัฐฯ 10 ปี', short: 'พันธบัตร 10 ปี', color: '--m-green', kind: 'rate' },
    DXY: { th: 'DXY ดัชนีดอลลาร์ตลาด', short: 'DXY', color: '--m-blue' },
    DTWEXBGS: { th: 'ดัชนีดอลลาร์ Broad ของเฟด', short: 'ดอลลาร์ Broad', color: '--m-green' },
    NETLIQ: { th: 'สภาพคล่องสุทธิของเฟด (Net Liquidity)', short: 'Net Liquidity', color: '--m-green', kind: 'bn' },
    GLD_TONNES: { th: 'ทองคำที่กองทุน SPDR GLD ถือ (ตัน)', short: 'GLD ถือทองคำ', color: '--m-orange', kind: 't' },
    CB_NET: { th: 'ธนาคารกลางซื้อสุทธิรายเดือน (ตัน)', short: 'ซื้อสุทธิ', color: '--m-green', kind: 't' },
    CB_TONNES: { th: 'ทองคำสำรองรวมของธนาคารกลาง (ตัน)', short: 'ทองคำสำรองรวม', color: '--m-purple', kind: 't' },
  };
  META.COUNTRY_NET = { th: 'การเปลี่ยนแปลงทองคำสำรองรายเดือน (ตัน)', short: 'เปลี่ยนแปลงรายเดือน', color: '--m-green', kind: 't' };
  META.COUNTRY_TONNES = { th: 'ทองคำสำรองรายประเทศ (ตัน)', short: 'ทองคำสำรอง', color: '--m-purple', kind: 't' };
  const DRIVERS = [
    { id: 'DFII10', why: 'ทองคำไม่มีดอกเบี้ย เมื่อผลตอบแทนแท้จริงของพันธบัตรสูงขึ้น การถือทองคำจึงเสียโอกาสมากขึ้น' },
    { id: 'DXY', why: 'ทองคำซื้อขายเป็นดอลลาร์ ดอลลาร์แข็งทำให้ทองคำแพงขึ้นสำหรับผู้ซื้อสกุลอื่น' },
    { id: 'T10YIE', why: 'เมื่อตลาดคาดเงินเฟ้อสูงขึ้น ความต้องการทองคำเพื่อรักษามูลค่าเงินมักเพิ่มขึ้น' },
  ];
  const EFFECT = { 1: { key: 'support', label: 'หนุน' }, '-1': { key: 'pressure', label: 'กดดัน' }, 0: { key: 'neutral', label: 'เป็นกลาง' } };
  // right: series on the right price axis; left: series on the left axis (flipped when `invert`).
  const TABS = [
    { id: 'price', label: '🥇 ราคาทองคำ', title: 'ราคาทองคำและเงิน',
      note: 'กดชื่อเพื่อสลับกราฟ · ทองคำแท่งไทยเป็นค่าประมาณจากราคาโลกและ USD/THB จึงขยับตามทั้งราคาโลกและค่าเงินบาท',
      panels: [{ title: 'ราคา (เลือกดูทีละรายการ)', right: ['XAUUSD', 'GOLD_THB', 'XAGUSD'], single: true }] },
    { id: 'real', label: '📉 ดอกเบี้ยแท้จริง', title: 'ทองคำ เทียบดอกเบี้ยแท้จริงสหรัฐฯ 10 ปี',
      note: 'แกนซ้ายของดอกเบี้ยแท้จริงกลับด้าน (ค่าต่ำอยู่ด้านบน) เส้นทั้งสองจึงควรเคลื่อนไปทางเดียวกัน · ช่วงที่ทองคำขึ้นสวนทางดอกเบี้ยแท้จริงแปลว่ามีแรงซื้ออื่นหนุนอยู่ เช่น ธนาคารกลางหรือความเสี่ยงภูมิรัฐศาสตร์',
      panels: [{ title: 'ทองคำ (แกนขวา) และดอกเบี้ยแท้จริง 10 ปี (แกนซ้าย กลับด้าน)', right: ['XAUUSD'], left: ['DFII10'], invert: true }] },
    { id: 'dollar', label: '💵 ดอลลาร์', title: 'ทองคำ เทียบดัชนีดอลลาร์',
      note: 'แกนซ้ายของดอลลาร์กลับด้าน (ดอลลาร์อ่อนอยู่ด้านบน) · ปกติดอลลาร์อ่อนหนุนทองคำ ถ้าทองคำขึ้นพร้อมดอลลาร์แข็งแปลว่าแรงซื้อทองคำแข็งแรงเป็นพิเศษ',
      panels: [{ title: 'ทองคำ (แกนขวา) และ DXY (แกนซ้าย กลับด้าน)', right: ['XAUUSD'], left: ['DXY'], invert: true }] },
    { id: 'inflation', label: '🔥 เงินเฟ้อ & สภาพคล่อง', title: 'ทองคำ เทียบเงินเฟ้อคาดการณ์และสภาพคล่องของเฟด',
      note: 'เงินเฟ้อคาดการณ์ = ผลตอบแทนพันธบัตร 10 ปี ลบดอกเบี้ยแท้จริง · Net Liquidity = งบดุลเฟด − RRP − TGA สภาพคล่องที่เพิ่มขึ้นมักหนุนสินทรัพย์ที่ไม่มีดอกเบี้ยอย่างทองคำ',
      panels: [{ title: 'ทองคำ (แกนขวา) และเงินเฟ้อคาดการณ์ 10 ปี (แกนซ้าย)', right: ['XAUUSD'], left: ['T10YIE'] },
        { title: 'ทองคำ (แกนขวา) และ Net Liquidity ของเฟด (แกนซ้าย พันล้านดอลลาร์)', right: ['XAUUSD'], left: ['NETLIQ'] }] },
    { id: 'etf', label: '🏦 กองทุน ETF', title: 'ทองคำ เทียบปริมาณทองคำที่กองทุน SPDR GLD ถือ',
      note: 'GLD เป็นกองทุน ETF ทองคำที่ใหญ่ที่สุดในโลก ปริมาณทองคำที่ถือเพิ่มขึ้นเมื่อมีเงินไหลเข้ากองทุน และลดลงเมื่อมีการขายคืน · ถ้าราคาทองคำขึ้นโดยที่กองทุนไม่ได้ถือเพิ่ม แปลว่าแรงซื้อมาจากกลุ่มอื่น เช่น ธนาคารกลาง · เป็นกองทุนเดียว ไม่ใช่ยอดรวมกองทุน ETF ทองคำทั้งโลก',
      panels: [{ title: 'ทองคำ (แกนขวา) และทองคำที่ GLD ถือ (แกนซ้าย ตัน)', right: ['XAUUSD'], left: ['GLD_TONNES'] }] },
    { id: 'official', label: '🏛️ ธนาคารกลาง', title: 'การซื้อทองคำของธนาคารกลางทั่วโลก',
      note: 'ยอดซื้อสุทธิ = ผลรวมการเปลี่ยนแปลงทองคำสำรองที่ธนาคารกลางแต่ละแห่งรายงานต่อ IMF ในเดือนนั้น แท่งเขียวคือซื้อสุทธิ แท่งแดงคือขายสุทธิ · นับเฉพาะที่รายงานอย่างเป็นทางการ ไม่รวมการซื้อที่ไม่เปิดเผย · เดือนที่ประเทศส่วนใหญ่ยังไม่รายงานจะยังไม่แสดง',
      panels: [{ title: 'ธนาคารกลางซื้อ/ขายทองคำสุทธิ รายเดือน (ตัน)', right: [], bars: ['CB_NET'] },
        { title: 'ทองคำ (แกนขวา) และทองคำสำรองรวมของธนาคารกลาง (แกนซ้าย ตัน)', right: ['XAUUSD'], left: ['CB_TONNES'] }] },
    { id: 'country', label: '🌏 รายประเทศ', title: 'ทองคำสำรองธนาคารกลางรายประเทศ',
      note: 'การเปลี่ยนแปลงทองคำสำรองที่รายงานต่อ IMF ไม่ใช่รายการซื้อขายโดยตรง และไม่รวมการซื้อที่ไม่เปิดเผย · ไม่คำนวณการเปลี่ยนแปลงรายเดือนเมื่อไม่มีข้อมูลเดือนก่อน · แต่ละประเทศอาจรายงานล่าสุดคนละเดือน',
      panels: [{ title: 'การเปลี่ยนแปลงทองคำสำรองรายเดือน (ตัน)', right: [], bars: ['COUNTRY_NET'] },
        { title: 'ทองคำสำรอง (แกนซ้าย ตัน) เทียบราคาทองคำโลก (แกนขวา)', right: ['XAUUSD'], left: ['COUNTRY_TONNES'] }] },
    { id: 'ratio', label: '⚖️ ทองคำ/เงิน', title: 'อัตราส่วนทองคำต่อเงิน',
      note: 'ทองคำ 1 ออนซ์แลกเงินได้กี่ออนซ์ · ค่าสูงมักเกิดในช่วงตลาดกลัวความเสี่ยง (ทองคำแข็งกว่าเงิน) ค่าที่ลดลงมักมากับช่วงเศรษฐกิจและภาคอุตสาหกรรมฟื้นตัว',
      panels: [{ title: 'อัตราส่วนทองคำต่อเงิน', right: ['GOLD_SILVER'] }] },
  ];
  const CARDS = ['XAUUSD', 'GOLD_THB', 'DFII10', 'DXY', 'T10YIE', 'GLD_TONNES'];
  const ROWS = ['XAUUSD', 'GOLD_THB', 'XAGUSD', 'GOLD_SILVER', 'DFII10', 'T10YIE', 'DGS10', 'DXY', 'DTWEXBGS', 'NETLIQ', 'GLD_TONNES'];
  // Thai names for the banks that move most often; others keep the IMF's English name.
  const COUNTRY = { POL: 'โปแลนด์', CHN: 'จีน', UZB: 'อุซเบกิสถาน', KAZ: 'คาซัคสถาน', BRA: 'บราซิล', CZE: 'เช็ก', CHL: 'ชิลี', KGZ: 'คีร์กีซสถาน', DEU: 'เยอรมนี', BGR: 'บัลแกเรีย',
    RUS: 'รัสเซีย', TUR: 'ตุรกี', GHA: 'กานา', IND: 'อินเดีย', THA: 'ไทย', SGP: 'สิงคโปร์', JOR: 'จอร์แดน', BOL: 'โบลิเวีย', QAT: 'กาตาร์', IRQ: 'อิรัก', EGY: 'อียิปต์', HUN: 'ฮังการี',
    PHL: 'ฟิลิปปินส์', IDN: 'อินโดนีเซีย', AZE: 'อาเซอร์ไบจาน', SRB: 'เซอร์เบีย', MNG: 'มองโกเลีย', KHM: 'กัมพูชา', JPN: 'ญี่ปุ่น', USA: 'สหรัฐฯ', ARE: 'สหรัฐอาหรับเอมิเรตส์', SAU: 'ซาอุดีอาระเบีย',
    GTM: 'กัวเตมาลา', BLR: 'เบลารุส', LBY: 'ลิเบีย', ZWE: 'ซิมบับเว', TJK: 'ทาจิกิสถาน', KOR: 'เกาหลีใต้', MYS: 'มาเลเซีย', MEX: 'เม็กซิโก', ARG: 'อาร์เจนตินา', ECU: 'เอกวาดอร์', COL: 'โคลอมเบีย' };
  const place = m => COUNTRY[m.code] || String(m.name || m.code).split(',')[0];
  const thMonth = m => `${Number(m.slice(5, 7))}/${m.slice(0, 4)}`;
  const tonnes = (v, digits = 1) => signed(v, `${num(Math.abs(v), digits)} ตัน`);
  let data = { series: {} }, official = null, tab = 'price', period = '3Y', charts = [], country = 'CHN';
  const hidden = new Set(['GOLD_THB', 'XAGUSD']);
  const S = id => data.series[id] || {};
  const P = id => clean(S(id).points);
  function fmt(id, v) {
    if (!isNum(v)) return '—';
    const kind = META[id].kind;
    if (kind === 'usd') return `$${num(v, 2)}`;
    if (kind === 'thb') return `฿${num(v, 0)}`;
    if (kind === 'rate') return `${num(v, 2)}%`;
    if (kind === 'bn') return `$${num(v, 0)} bn`;
    if (kind === 't') return `${num(v, 2)} ตัน`;
    return num(v, 2);
  }
  // Rates move in basis points and holdings in tonnes; everything else in %.
  const absolute = id => META[id].kind === 'rate' || META[id].kind === 't';
  function move(id, days) { return absolute(id) ? change(P(id), days) : pctChange(P(id), days); }
  function delta(id, days) {
    const v = move(id, days);
    if (!isNum(v)) return '—';
    if (META[id].kind === 't') return signed(v, `${num(Math.abs(v), 2)} ตัน`);
    return META[id].kind === 'rate' ? signed(v, `${Math.abs(Math.round(v * 100))} bps`) : signed(v, `${Math.abs(v).toFixed(2)}%`);
  }
  const effects = () => DRIVERS.map(d => driver(d.id, move(d.id, 30)));
  function renderPulse() {
    const now = last(P('XAUUSD')), st = stats(P('XAUUSD'), 365), scores = effects(), view = bias(scores);
    const up = scores.filter(s => s === 1).length, down = scores.filter(s => s === -1).length;
    const fromHigh = now && isNum(st.high) && st.high > 0 ? (now[1] / st.high - 1) * 100 : null;
    $('gold-meter').className = `macro-meter gold-${view.key}`;
    $('gold-meter').innerHTML = `<span class="eyebrow">Gold Drivers · 1 เดือน</span><strong>${esc(view.label)}</strong>`
      + `<p>${esc(view.en)} · หนุน ${up} · กดดัน ${down} จาก ${scores.filter(isNum).length} ปัจจัย</p>`
      + `<p>ทองคำ ${fmt('XAUUSD', now?.[1])}${now ? ` ณ ${thDate(now[0])}` : ''} · 1 เดือน ${delta('XAUUSD', 30)} · 1 ปี ${delta('XAUUSD', 365)}</p>`
      + `<p>${isNum(fromHigh) ? (fromHigh >= -0.005 ? 'อยู่ที่จุดสูงสุดในรอบ 52 สัปดาห์' : `ต่ำกว่าจุดสูงสุด 52 สัปดาห์ ${Math.abs(fromHigh).toFixed(1)}%`) : 'ยังคำนวณเทียบ 52 สัปดาห์ไม่ได้'}</p>`;
    $('gold-cards').innerHTML = CARDS.map(id => {
      const now = last(P(id));
      return `<article class="macro-card"><h3>${esc(META[id].th)}</h3><strong>${fmt(id, now?.[1])}</strong><small>1 เดือน ${delta(id, 30)}</small><small>${now ? `ณ ${thDate(now[0])}` : 'ไม่มีข้อมูล'}</small></article>`;
    }).join('');
  }
  function renderDrivers() {
    $('gold-drivers').innerHTML = '<thead><tr><th scope="col">ปัจจัย</th><th scope="col">ล่าสุด</th><th scope="col">เปลี่ยนแปลง 1 เดือน</th><th scope="col">ผลต่อทองคำ</th><th scope="col">เหตุผล</th></tr></thead><tbody>'
      + DRIVERS.map(d => {
        const now = last(P(d.id)), score = driver(d.id, move(d.id, 30)), effect = EFFECT[score];
        return `<tr><th scope="row">${esc(META[d.id].th)}<small>${now ? `ณ ${thDate(now[0])}` : ''}</small></th><td>${fmt(d.id, now?.[1])}</td><td>${delta(d.id, 30)}</td>`
          + `<td>${effect ? `<span class="macro-badge gold-${effect.key}">${effect.label}</span>` : '—'}</td><td>${esc(d.why)}</td></tr>`;
      }).join('') + '</tbody>';
  }
  function renderTable() {
    const gold = P('XAUUSD');
    $('gold-table').innerHTML = '<thead><tr><th scope="col">รายการ</th><th scope="col">ล่าสุด</th><th scope="col">1 วัน</th><th scope="col">1 สัปดาห์</th><th scope="col">1 เดือน</th><th scope="col">1 ปี</th><th scope="col">ต่ำสุด 52 สัปดาห์</th><th scope="col">สูงสุด 52 สัปดาห์</th><th scope="col">สัมพันธ์กับทองคำ</th><th scope="col">ที่มา</th></tr></thead><tbody>'
      + ROWS.map(id => {
        const now = last(P(id)), st = stats(P(id), 365), corr = id === 'XAUUSD' ? null : correlation(gold, P(id), { diff: META[id].kind === 'rate' });
        const source = S(id).source === 'derived' ? 'คำนวณ' : S(id).source || '—';
        return `<tr><th scope="row">${esc(META[id].th)}<small>${now ? `ณ ${thDate(now[0])}` : ''}</small></th><td>${fmt(id, now?.[1])}</td><td>${S(id).freq === 'W' ? '—' : delta(id, 1)}</td><td>${delta(id, 7)}</td><td>${delta(id, 30)}</td><td>${delta(id, 365)}</td><td>${fmt(id, st.low)}</td><td>${fmt(id, st.high)}</td><td>${isNum(corr) ? signed(corr, Math.abs(corr).toFixed(2)) : '—'}</td><td>${esc(source)}</td></tr>`;
      }).join('') + '</tbody>';
  }
  function drawPanel(panel, index) {
    const box = document.querySelector(`[data-panel="${index}"]`), el = box.querySelector('.macro-chart'), tip = box.querySelector('.macro-tooltip');
    const ids = [...(panel.bars || []), ...panel.right, ...(panel.left || [])];
    const end = tab === 'country' ? last(P('COUNTRY_TONNES'))?.[0] : ids.map(id => last(P(id))?.[0]).filter(Boolean).sort().at(-1);
    const shown = ids.filter(id => !hidden.has(id)).map(id => ({ id, left: (panel.left || []).includes(id), bar: (panel.bars || []).includes(id), rows: end ? (PERIODS[period] > 730 && S(id).freq !== 'M' ? weekly : clean)(windowed(P(id), PERIODS[period], end)) : [] })).filter(s => s.rows.length > 1);
    box.querySelector('.macro-empty').hidden = shown.length > 0;
    el.hidden = !shown.length;
    if (!shown.length) return;
    const LW = globalThis.LightweightCharts, style = getComputedStyle(document.body), color = key => style.getPropertyValue(key).trim();
    const chart = LW.createChart(el, {
      autoSize: true, layout: { attributionLogo: false, background: { type: 'solid', color: color('--bg') }, textColor: color('--text-3'), fontFamily: style.fontFamily },
      grid: { vertLines: { visible: false }, horzLines: { color: color('--grid') } },
      timeScale: { borderColor: color('--border'), rightOffset: 2, minBarSpacing: 0.2 },
      rightPriceScale: { borderColor: color('--border'), visible: shown.some(s => !s.left) },
      leftPriceScale: { borderColor: color('--border'), visible: shown.some(s => s.left), invertScale: Boolean(panel.invert) },
      crosshair: { mode: LW.CrosshairMode.Normal },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }, handleScale: { mouseWheel: false, pinch: true },
    });
    charts.push(chart);
    shown.forEach(s => {
      if (s.bar) { // signed monthly amounts: green above zero, red below
        const bars = chart.addSeries(LW.HistogramSeries, { priceLineVisible: false, lastValueVisible: false, priceFormat: { type: 'custom', minMove: 0.1, formatter: v => num(v, 0) } });
        bars.setData(s.rows.map(r => ({ time: r[0], value: r[1], color: color(r[1] < 0 ? '--m-red' : '--m-green') })));
        return;
      }
      const line = chart.addSeries(LW.LineSeries, { color: color(META[s.id].color), lineWidth: 2, priceLineVisible: false, lastValueVisible: true, priceScaleId: s.left ? 'left' : 'right',
        priceFormat: { type: 'custom', minMove: 0.01, formatter: v => fmt(s.id, v).replace(/[$฿]| bn| ตัน/g, '') } });
      line.setData(s.rows.map(r => ({ time: r[0], value: r[1] })));
    });
    chart.timeScale().fitContent();
    const show = param => {
      const t = param.time, day = typeof t === 'string' ? t : t && typeof t === 'object' ? `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}` : null;
      if (!day || !param.point || param.point.x < 0 || param.point.y < 0) { tip.hidden = true; return; }
      tip.innerHTML = `<b>${thDate(day)}</b>` + shown.map(s => `<p style="--series-color:${color(META[s.id].color)}"><span>${esc(META[s.id].short)}</span><span>${fmt(s.id, at(s.rows, day)?.[1])}</span></p>`).join('');
      tip.hidden = false;
      tip.style.left = Math.max(0, Math.min(el.clientWidth - tip.offsetWidth, param.point.x + 12)) + 'px';
      tip.style.top = Math.max(0, Math.min(el.clientHeight - tip.offsetHeight, param.point.y + 12)) + 'px';
    };
    chart.subscribeCrosshairMove(show);
    chart.subscribeClick(show);
  }
  function renderCharts() {
    charts.forEach(c => c.remove()); charts = [];
    const current = TABS.find(t => t.id === tab), style = getComputedStyle(document.body);
    $('gold-country-controls').hidden = tab !== 'country';
    $('gold-tab-title').textContent = current.title + (tab === 'country' && official?.countries?.[country] ? ` · ${place({ code: country, ...official.countries[country] })}` : '');
    $('gold-tab-note').textContent = current.note;
    $('gold-panels').innerHTML = current.panels.map((p, i) => `<div class="macro-panel" data-panel="${i}"><h3>${esc(p.title)}</h3><div class="macro-legend">`
      + [...(p.bars || []), ...p.right, ...(p.left || [])].map(id => `<button type="button" data-toggle="${id}" data-in="${i}" aria-pressed="${!hidden.has(id)}" style="--series-color:${style.getPropertyValue(META[id].color).trim()}"><i></i>${esc(META[id].short)} ${fmt(id, (tab === 'country' && last(P('COUNTRY_TONNES')) ? at(P(id), last(P('COUNTRY_TONNES'))[0]) : last(P(id)))?.[1])}</button>`).join('')
      + `</div><div class="macro-plot"><div class="macro-chart" role="img" aria-label="${esc(p.title)}"></div><div class="macro-tooltip" hidden></div><div class="macro-empty" hidden>ไม่มีข้อมูลสำหรับชุดที่เลือก</div></div></div>`).join('');
    document.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.toggle, panel = current.panels[b.dataset.in];
      if (panel.single) { panel.right.forEach(s => hidden.add(s)); hidden.delete(id); } else if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
      renderCharts();
    }));
    current.panels.forEach(drawPanel);
  }
  function selectCountry() {
    const selected = official?.countries?.[country];
    Object.assign(data.series, countrySeries(selected));
    hidden.delete('COUNTRY_NET'); hidden.delete('COUNTRY_TONNES');
    if (!selected) {
      $('gold-country-cards').innerHTML = '<p class="macro-sub">ยังไม่มีประวัติรายประเทศที่ยืนยันจาก IMF</p>';
      return;
    }
    const month = thMonth(selected.asOf);
    const value = v => isNum(v) ? tonnes(v) : '—';
    $('gold-country-cards').innerHTML = `<article class="macro-card"><h3>${esc(place({ code: country, ...selected }))} · ทองคำสำรอง</h3><strong>${isNum(selected.tonnes) ? `${num(selected.tonnes, 1)} ตัน` : '—'}</strong><small>รายงานล่าสุด ${month}</small></article>`
      + `<article class="macro-card"><h3>เปลี่ยนแปลงรายเดือน</h3><strong>${value(selected.m1)}</strong><small>เดือน ${month} · ต้องมีข้อมูลเดือนก่อน</small></article>`
      + `<article class="macro-card"><h3>เปลี่ยนแปลง 12 เดือน</h3><strong>${value(selected.m12)}</strong><small>ถึงเดือน ${month} · ต้องมีข้อมูลเดือนเดียวกันปีก่อน</small></article>`;
  }
  function setupCountries() {
    const countries = Object.entries(official?.countries || {}).filter(([, c]) => clean(c.holdings).length > 1);
    const preferred = ['CHN', 'POL', 'IND', 'TUR', 'KAZ', 'SGP', 'THA', 'CZE', 'RUS'];
    countries.sort(([a, x], [b, y]) => {
      const rank = c => preferred.includes(c) ? preferred.indexOf(c) : preferred.length;
      return rank(a) - rank(b) || place({ code: a, ...x }).localeCompare(place({ code: b, ...y }), 'th');
    });
    const select = $('gold-country');
    select.innerHTML = countries.length ? countries.map(([code, c]) => `<option value="${esc(code)}">${esc(place({ code, ...c }))}${code === 'CHN' ? ' (PBOC)' : ''}</option>`).join('') : '<option value="">ไม่มีข้อมูลรายประเทศ</option>';
    country = countries.some(([code]) => code === 'CHN') ? 'CHN' : countries[0]?.[0] || '';
    select.value = country; select.disabled = !countries.length;
    select.addEventListener('change', () => { country = select.value; selectCountry(); renderCharts(); });
    selectCountry();
  }
  // Central bank purchases are context, like GLD holdings: they are shown but never scored as a driver.
  function renderOfficial() {
    const net = P('CB_NET'), total = P('CB_TONNES'), now = last(net), movers = Array.isArray(official?.movers) ? official.movers : [];
    if (!now || !official?.asOf) {
      $('gold-official-sub').textContent = 'ยังไม่มีข้อมูลการซื้อของธนาคารกลาง ดูตัวเลขล่าสุดได้จากแหล่งต้นทางด้านล่าง';
      $('gold-official-cards').innerHTML = ''; $('gold-official-movers').innerHTML = ''; $('gold-official').innerHTML = '';
      return;
    }
    const month = thMonth(official.asOf), year = net.slice(-12), sum12 = year.length === 12 ? year.reduce((a, p) => a + p[1], 0) : null;
    const pending = (Array.isArray(official.pending) ? official.pending : []).map(p => `${thMonth(p[0])} (${p[1]} แห่ง)`);
    $('gold-official-sub').textContent = `ข้อมูลล่าสุดที่รายงานครบ: เดือน ${month} จากธนาคารกลาง ${official.reporters} แห่ง`
      + (pending.length ? ` · ยังรายงานไม่ครบจึงยังไม่นับ: ${pending.join(', ')}` : '');
    const card = (title, value, small) => `<article class="macro-card"><h3>${esc(title)}</h3><strong>${value}</strong><small>${esc(small)}</small></article>`;
    $('gold-official-cards').innerHTML = card(`ซื้อสุทธิเดือน ${month}`, tonnes(now[1]), now[1] < 0 ? 'ขายมากกว่าซื้อ' : 'ซื้อมากกว่าขาย')
      + card('ซื้อสุทธิรวม 12 เดือน', isNum(sum12) ? tonnes(sum12, 0) : '—', `ถึงเดือน ${month}`)
      + card('ทองคำสำรองรวม', last(total) ? `${num(last(total)[1], 0)} ตัน` : '—', 'ธนาคารกลางที่รายงานต่อ IMF');
    const moved = movers.filter(m => isNum(m.m1) && Math.abs(m.m1) >= 0.5).sort((a, b) => b.m1 - a.m1);
    const list = rows => rows.map(m => `${esc(place(m))} ${tonnes(m.m1)}`).join(' · ') || 'ไม่มีแห่งใดเกิน 0.5 ตัน';
    $('gold-official-movers').innerHTML = `<p><b>ซื้อมากที่สุดเดือน ${month}:</b> ${list(moved.filter(m => m.m1 > 0).slice(0, 5))}</p>`
      + `<p><b>ขายมากที่สุดเดือน ${month}:</b> ${list(moved.filter(m => m.m1 < 0).reverse().slice(0, 5))}</p>`;
    // Ten largest buyers and five largest sellers over 12 months keep the table short on a phone.
    const by12 = movers.filter(m => isNum(m.m12)).sort((x, y) => y.m12 - x.m12);
    const ranked = [...by12.filter(m => m.m12 > 0).slice(0, 10), ...by12.filter(m => m.m12 < 0).slice(-5)];
    $('gold-official').innerHTML = `<thead><tr><th scope="col">ธนาคารกลาง</th><th scope="col">ถือทองคำ</th><th scope="col">เดือน ${month}</th><th scope="col">12 เดือน</th><th scope="col">รายงานล่าสุด</th></tr></thead><tbody>`
      + ranked.map(m => `<tr><th scope="row">${esc(place(m))}</th><td>${isNum(m.tonnes) ? `${num(m.tonnes, 1)} ตัน` : '—'}</td><td>${isNum(m.m1) ? tonnes(m.m1) : '—'}</td>`
        + `<td>${isNum(m.m12) ? `<span class="macro-badge gold-${m.m12 > 0 ? 'support' : m.m12 < 0 ? 'pressure' : 'neutral'}">${tonnes(m.m12)}</span>` : '—'}</td><td>${m.asOf ? thMonth(m.asOf) : '—'}</td></tr>`).join('') + '</tbody>';
  }
  function renderHeader() {
    const ids = Object.keys(META).filter(id => P(id).length), newest = last(P('XAUUSD'))?.[0];
    const age = newest ? Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(newest)) / DAY) : null;
    $('gold-asof').innerHTML = newest ? `ราคาทองคำล่าสุด ณ ${thDate(newest)}${age > 5 ? ` <span class="macro-stale">· ล่าช้า ${age} วัน</span>` : ''}` : 'ยังไม่มีข้อมูลราคาทองคำ';
    const sources = [...new Set(ids.map(id => S(id).source).filter(s => s && s !== 'derived'))];
    $('gold-status').textContent = `ที่มา: ${sources.join(' / ') || '—'} · ${ids.length} ชุดข้อมูล · ข้อมูลจาก FRED ออกช้ากว่าราคาตลาด 1–2 วันทำการ ดูวันที่ของแต่ละรายการในตาราง`;
  }
  async function load() {
    try {
      const r = await fetch(`data/macro.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error('load');
      const json = await r.json();
      if (!json || typeof json.series !== 'object') throw new Error('invalid');
      data = json;
      try { // GLD holdings live in their own file; the page keeps working without it
        const etf = await (await fetch(`data/gold.json?t=${Date.now()}`, { cache: 'no-store' })).json();
        if (etf && etf.series && typeof etf.series === 'object') data = { ...json, series: { ...json.series, ...etf.series } };
      } catch { /* shown as no data */ }
      try { // central bank gold is a third file; the page keeps working without it
        const cb = await (await fetch(`data/central_banks.json?t=${Date.now()}`, { cache: 'no-store' })).json();
        if (cb && cb.series && typeof cb.series === 'object') { official = cb; data = { ...data, series: { ...data.series, ...cb.series } }; }
      } catch { /* shown as no data */ }
      $('gold-tabs').innerHTML = TABS.map(t => `<button type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}">${esc(t.label)}</button>`).join('');
      document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; document.querySelectorAll('[data-tab]').forEach(el => el.setAttribute('aria-selected', String(el === b))); renderCharts(); }));
      document.querySelectorAll('[data-period]').forEach(b => b.addEventListener('click', () => { period = b.dataset.period; document.querySelectorAll('[data-period]').forEach(el => el.setAttribute('aria-pressed', String(el === b))); renderCharts(); }));
      setupCountries(); renderHeader(); renderPulse(); renderDrivers(); renderCharts(); renderTable(); renderOfficial();
    } catch {
      $('gold-status').textContent = 'โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่';
      $('gold-asof').textContent = 'ไม่สามารถอ่านข้อมูล';
    }
  }
  document.addEventListener('themechange', () => { if ($('gold-tabs').children.length) renderCharts(); }); // chart canvases keep the colours they were drawn with
  load();
})();
