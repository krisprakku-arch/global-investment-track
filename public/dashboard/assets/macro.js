(function () {
  'use strict';
  const DAY = 86400000;
  const PERIODS = { '1Y': 365, '3Y': 1096, '5Y': 1826, '10Y': 3652 };
  const isNum = n => typeof n === 'number' && Number.isFinite(n);
  const clean = pts => (Array.isArray(pts) ? pts : []).filter(p => Array.isArray(p) && /^\d{4}-\d{2}-\d{2}$/.test(p[0]) && isNum(p[1]));
  const shift = (day, days) => new Date(Date.parse(day + 'T00:00:00Z') - days * DAY).toISOString().slice(0, 10);
  const last = pts => clean(pts).at(-1) || null;
  // Latest observation on or before `day`; null when it is more than maxGap days older than `day`.
  function at(pts, day, maxGap = 45) {
    const hit = clean(pts).filter(p => p[0] <= day).at(-1);
    return hit && (Date.parse(day) - Date.parse(hit[0])) / DAY <= maxGap ? hit : null;
  }
  function windowed(pts, days, end) {
    const data = clean(pts), stop = end || data.at(-1)?.[0];
    if (!stop) return [];
    const start = shift(stop, days);
    return data.filter(p => p[0] >= start && p[0] <= stop);
  }
  function change(pts, days) {
    const now = last(pts), base = now && at(pts, shift(now[0], days));
    return now && base && base[0] !== now[0] ? now[1] - base[1] : null;
  }
  function pctChange(pts, days) {
    const now = last(pts), base = now && at(pts, shift(now[0], days));
    return now && base && base[0] !== now[0] && base[1] !== 0 ? (now[1] / base[1] - 1) * 100 : null;
  }
  function stats(pts, days) {
    const values = windowed(pts, days).map(p => p[1]);
    if (values.length < 2) return { avg: null, high: null, low: null };
    return { avg: values.reduce((a, b) => a + b, 0) / values.length, high: Math.max(...values), low: Math.min(...values) };
  }
  // Share of observations in the window that are at or below the latest value (0-100).
  function percentile(pts, days) {
    const values = windowed(pts, days).map(p => p[1]), now = last(pts);
    return now && values.length >= 20 ? values.filter(v => v <= now[1]).length / values.length * 100 : null;
  }
  // Credit Risk Meter on US High Yield OAS in bps.
  function creditRegime(hy) {
    if (!isNum(hy)) return { key: 'unknown', label: 'ไม่มีข้อมูล', en: 'No data' };
    if (hy >= 700) return { key: 'crisis', label: 'วิกฤต', en: 'Crisis' };
    if (hy >= 500) return { key: 'stress', label: 'ตึงเครียด', en: 'Stress' };
    if (hy >= 400) return { key: 'caution', label: 'เฝ้าระวัง', en: 'Caution' };
    return { key: 'normal', label: 'ปกติ', en: 'Normal' };
  }
  function percentileStatus(p) {
    if (!isNum(p)) return { key: 'unknown', label: '—' };
    if (p >= 85) return { key: 'stress', label: 'ตึงเครียด' };
    if (p >= 60) return { key: 'caution', label: 'เฝ้าระวัง' };
    return { key: 'normal', label: 'ปกติ' };
  }
  // Indicator-table signals. Every rule reads only the series itself; null (shown as —) when the data cannot support a verdict.
  const HEAT = new Set(['BAMLC0A0CMEY', 'BAMLC0A4CBBBEY', 'BAMLH0A1HYBBEY', 'BAMLH0A2HYBEY', 'BAMLH0A3HYCEY', 'BAMLH0A0HYM2EY', 'WLCFLL', 'DRCRELEXFACBS', 'DRCCLACBS', 'DRALACBS']); // higher 5-year percentile = worse
  const RATES = new Set(['FEDFUNDS', 'DGS10', 'DGS2', 'DGS3MO']); // ranked within their own 5 years, in thirds
  const POOLS = new Set(['NETLIQ', 'WALCL', 'WRESBAL', 'DPSACBW027SBOG']); // growing over a year = easier
  const DRAINS = new Set(['RRPONTSYD', 'WTREGEN']); // growing over 3 months = cash leaving markets
  const EASY = { key: 'normal', label: 'ผ่อนคลาย' }, TIGHT = { key: 'stress', label: 'ตึงตัว' }, FINE = { key: 'normal', label: 'ปกติ' }, MID = { key: 'caution', label: 'ปานกลาง' };
  function signal(id, v, pts) {
    if (!isNum(v)) return null;
    if (id === 'T10Y2Y' || id === 'T10Y3M') return v < 0 ? { key: 'stress', label: 'Inverted' } : FINE;
    if (id === 'SAHMREALTIME') return v >= 0.5 ? { key: 'crisis', label: 'สัญญาณถดถอย' } : FINE;
    if (id === 'NFCI' || id === 'STLFSI4') return v > 0 ? TIGHT : EASY;
    if (id === 'CPI_YOY' || id === 'COREPCE_YOY') return v <= 2.5 ? { key: 'normal', label: 'เข้าเป้าหมาย' } : v <= 3.5 ? { key: 'caution', label: 'เฝ้าระวัง' } : { key: 'stress', label: 'สูงกว่าเป้า' };
    if (id === 'UNRATE') return v <= 4.2 ? { key: 'normal', label: 'แข็งแกร่ง' } : v <= 4.8 ? { key: 'caution', label: 'เฝ้าระวัง' } : { key: 'stress', label: 'อ่อนแอ' };
    if (id === 'PAYEMS_CHG') return v > 150 ? { key: 'normal', label: 'แข็งแกร่ง' } : v >= 50 ? { key: 'caution', label: 'ชะลอตัว' } : { key: 'stress', label: 'ซบเซา' };
    if (id === 'DFII10') return v < 1 ? EASY : v <= 2 ? MID : TIGHT;
    if (HEAT.has(id)) { const p = percentile(pts, PERIODS['5Y']); return isNum(p) ? percentileStatus(p) : null; }
    if (RATES.has(id)) { const p = percentile(pts, PERIODS['5Y']); return !isNum(p) ? null : p < 100 / 3 ? EASY : p <= 200 / 3 ? MID : TIGHT; }
    if (POOLS.has(id)) { const c = pctChange(pts, 365); return !isNum(c) ? null : c >= 2 ? EASY : c <= -2 ? TIGHT : FINE; }
    if (DRAINS.has(id)) { const c = change(pts, 91); return !isNum(c) ? null : c >= 50 ? TIGHT : c <= -50 ? EASY : FINE; }
    if (id === 'SP500') { // distance below the 52-week high
      const high = stats(pts, 365).high;
      if (!isNum(high) || high <= 0) return null;
      return v <= high * 0.8 ? { key: 'stress', label: 'ตลาดหมี' } : v <= high * 0.9 ? { key: 'caution', label: 'ปรับฐาน' } : FINE;
    }
    return null;
  }
  // Recession spans arrive as first-of-month flags; stretch each span to the end of its last month.
  function inRecession(day, spans) {
    return (spans || []).some(([s, e]) => day >= s && day <= e.slice(0, 8) + '31');
  }
  // Older history is stored weekly, so long ranges are drawn weekly throughout to keep the time axis even.
  function weekly(pts) {
    const weeks = new Map();
    for (const p of clean(pts)) weeks.set(Math.floor((Date.parse(p[0]) / DAY + 3) / 7), p);
    return [...weeks.values()];
  }
  globalThis.MacroDesk = { PERIODS, weekly, clean, shift, last, at, windowed, change, pctChange, stats, percentile, creditRegime, percentileStatus, signal, inRecession };
  if (typeof document === 'undefined') return;

  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const signed = (v, text) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${text}`;
  const thDate = d => { const [y, m, dd] = d.split('-'); return `${Number(dd)}/${Number(m)}/${y}`; };
  const META = {
    BAMLH0A0HYM2: { th: 'High Yield (รวม)', short: 'HY', color: '--m-orange' },
    BAMLC0A0CM: { th: 'Investment Grade', short: 'IG', color: '--m-blue' },
    BAMLH0A1HYBB: { th: 'BB (เสี่ยงต่ำสุดใน HY)', short: 'BB', color: '--m-green' },
    BAMLH0A2HYB: { th: 'B', short: 'B', color: '--m-purple' },
    BAMLH0A3HYC: { th: 'CCC และต่ำกว่า', short: 'CCC', color: '--m-red' },
    HY_IG: { th: 'ส่วนต่าง HY − IG', short: 'HY−IG', color: '--m-yellow' },
    BAMLC0A0CMEY: { th: 'Yield หุ้นกู้ Investment Grade', short: 'IG', color: '--m-blue' },
    BAMLC0A4CBBBEY: { th: 'Yield หุ้นกู้ BBB', short: 'BBB', color: '--m-yellow' },
    BAMLH0A1HYBBEY: { th: 'Yield หุ้นกู้ BB', short: 'BB', color: '--m-green' },
    BAMLH0A2HYBEY: { th: 'Yield หุ้นกู้ B', short: 'B', color: '--m-purple' },
    BAMLH0A3HYCEY: { th: 'Yield หุ้นกู้ CCC และต่ำกว่า', short: 'CCC', color: '--m-red' },
    BAMLH0A0HYM2EY: { th: 'Yield หุ้นกู้ High Yield (รวม)', short: 'HY', color: '--m-orange' },
    NFCI: { th: 'Chicago Fed NFCI', short: 'NFCI', color: '--m-blue', digits: 3 },
    STLFSI4: { th: 'St. Louis Fed Stress Index', short: 'STLFSI4', color: '--m-orange', digits: 3 },
    NETLIQ: { th: 'Net Liquidity (WALCL − RRP − TGA)', short: 'Net Liquidity', color: '--m-blue', pct: true },
    WALCL: { th: 'งบดุลเฟด (Total Assets)', short: 'งบดุลเฟด', color: '--m-green', pct: true },
    RRPONTSYD: { th: 'Reverse Repo (RRP)', short: 'RRP', color: '--m-purple', pct: true },
    WTREGEN: { th: 'บัญชีคลังสหรัฐฯ (TGA)', short: 'TGA', color: '--m-orange', pct: true },
    SP500: { th: 'S&P 500', short: 'S&P 500', color: '--m-yellow', pct: true, digits: 2 },
    FEDFUNDS: { th: 'Fed Funds Rate', short: 'Fed Funds', color: '--m-blue' },
    DGS10: { th: 'พันธบัตรสหรัฐฯ 10 ปี', short: '10Y', color: '--m-blue' },
    DGS2: { th: 'พันธบัตรสหรัฐฯ 2 ปี', short: '2Y', color: '--m-green' },
    DGS3MO: { th: 'ตั๋วเงินคลัง 3 เดือน', short: '3M', color: '--m-orange' },
    DFII10: { th: 'Real Yield 10 ปี (TIPS)', short: 'Real 10Y', color: '--m-purple' },
    T10Y2Y: { th: 'ส่วนต่าง 10Y − 2Y', short: '10Y−2Y', color: '--m-blue' },
    T10Y3M: { th: 'ส่วนต่าง 10Y − 3M', short: '10Y−3M', color: '--m-orange' },
    CPI_YOY: { th: 'เงินเฟ้อ CPI (YoY)', short: 'CPI YoY', color: '--m-orange' },
    COREPCE_YOY: { th: 'Core PCE (YoY)', short: 'Core PCE YoY', color: '--m-green' },
    UNRATE: { th: 'อัตราการว่างงาน', short: 'ว่างงาน', color: '--m-blue' },
    SAHMREALTIME: { th: 'Sahm Rule', short: 'Sahm Rule', color: '--m-red' },
    PAYEMS_CHG: { th: 'Nonfarm Payrolls (เปลี่ยนแปลงรายเดือน)', short: 'NFP', color: '--m-green' },
    // heat: status from the 5-year percentile (higher = worse); slow: quarterly data, so cards compare with a year ago.
    WRESBAL: { th: 'เงินสำรองธนาคารที่เฟด', short: 'เงินสำรอง', color: '--m-blue', pct: true },
    DPSACBW027SBOG: { th: 'เงินฝากรวมธนาคารพาณิชย์', short: 'เงินฝาก', color: '--m-green', pct: true },
    WLCFLL: { th: 'เงินที่ธนาคารกู้จากเฟด', short: 'กู้จากเฟด', color: '--m-orange', pct: true, heat: true },
    DRCRELEXFACBS: { th: 'หนี้ค้างชำระอสังหาฯ เชิงพาณิชย์ (CRE)', short: 'CRE', color: '--m-red', heat: true, slow: true },
    DRCCLACBS: { th: 'หนี้ค้างชำระบัตรเครดิต', short: 'บัตรเครดิต', color: '--m-purple', heat: true, slow: true },
    DRALACBS: { th: 'หนี้ค้างชำระสินเชื่อรวม', short: 'สินเชื่อรวม', color: '--m-blue', heat: true, slow: true },
  };
  const TABS = [
    { id: 'credit', label: '🚨 Credit Spreads', title: 'Credit Spreads และความตึงเครียดทางการเงิน',
      note: 'Credit Spread ที่กว้างขึ้นเร็วมักเตือนก่อนตลาดหุ้น โดยกลุ่ม CCC มักขยับก่อนและแรงที่สุด · Effective Yield = Spread + ดอกเบี้ยพันธบัตร คือดอกเบี้ยที่บริษัทต้องจ่ายจริงเมื่อออกหุ้นกู้ใหม่ · กดชื่อชุดข้อมูลเพื่อเปิด/ปิดเส้น',
      panels: [
        { title: 'Credit Spread ตามอันดับเครดิต (bps)', series: ['BAMLH0A0HYM2', 'BAMLC0A0CM', 'BAMLH0A1HYBB', 'BAMLH0A2HYB', 'BAMLH0A3HYC', 'HY_IG'], off: ['BAMLH0A3HYC', 'HY_IG'], lines: [{ price: 500, title: 'เฝ้าระวัง 500', color: '--m-orange' }, { price: 700, title: 'วิกฤต 700', color: '--m-red' }] },
        { title: 'ต้นทุนกู้ยืมจริงของบริษัทสหรัฐฯ: Effective Yield ตามอันดับเครดิต เทียบพันธบัตร 10 ปี (%)', series: ['BAMLC0A0CMEY', 'BAMLC0A4CBBBEY', 'BAMLH0A1HYBBEY', 'BAMLH0A2HYBEY', 'BAMLH0A0HYM2EY', 'BAMLH0A3HYCEY', 'DGS10'], off: ['BAMLH0A3HYCEY'], colors: { DGS10: '--text-3' } },
        { title: 'ดัชนีความตึงเครียดทางการเงิน (มากกว่า 0 = ตึงตัวกว่าปกติ)', series: ['NFCI', 'STLFSI4'], lines: [{ price: 0, title: '0', color: '--text-3' }] },
      ] },
    { id: 'liquidity', label: '💧 Net Liquidity', title: 'สภาพคล่องสุทธิของเฟดเทียบราคาสินทรัพย์',
      note: 'Net Liquidity = งบดุลเฟด − RRP − TGA · สภาพคล่องที่เพิ่มขึ้นมักหนุนสินทรัพย์เสี่ยง',
      panels: [
        { title: 'Net Liquidity (แกนขวา) เทียบ S&P 500 (แกนซ้าย)', series: ['NETLIQ', 'SP500'], left: ['SP500'] },
        { title: 'องค์ประกอบสภาพคล่อง', series: ['WALCL', 'RRPONTSYD', 'WTREGEN'] },
      ] },
    { id: 'banks', label: '🏦 ธนาคารพาณิชย์', title: 'สุขภาพระบบธนาคารพาณิชย์สหรัฐฯ',
      note: 'เงินสำรองและเงินฝากที่ลดลงเร็วสะท้อนสภาพคล่องตึงตัว · ยอดกู้จากเฟดที่พุ่งขึ้นแปลว่ามีธนาคารขาดสภาพคล่อง (เช่น มี.ค. 2023) · หนี้ค้างชำระเป็นข้อมูลรายไตรมาสและออกช้าราว 2 เดือน',
      panels: [
        { title: 'เงินสำรองที่เฟด (แกนขวา) เทียบเงินฝากรวม (แกนซ้าย)', series: ['WRESBAL', 'DPSACBW027SBOG'], left: ['DPSACBW027SBOG'] },
        { title: 'เงินที่ธนาคารกู้จากเฟด (Discount Window และวงเงินช่วยเหลืออื่น)', series: ['WLCFLL'] },
        { title: 'อัตราหนี้ค้างชำระตามประเภทสินเชื่อ (%)', series: ['DRCRELEXFACBS', 'DRCCLACBS', 'DRALACBS'] },
      ] },
    { id: 'curve', label: '📈 Yield Curve', title: 'เส้นอัตราผลตอบแทนและสัญญาณถดถอย',
      note: 'ส่วนต่างติดลบ (Inverted) มักเกิดก่อนเศรษฐกิจถดถอย และการกลับมาเป็นบวกอย่างรวดเร็วมักเกิดใกล้จุดเริ่มถดถอย · แถบสีเทา = ช่วงเศรษฐกิจถดถอย (NBER)',
      panels: [
        { title: 'อัตราผลตอบแทนพันธบัตรสหรัฐฯ (%)', series: ['DGS10', 'DGS2', 'DGS3MO', 'DFII10'] },
        { title: 'ส่วนต่างอัตราผลตอบแทน (bps)', series: ['T10Y2Y', 'T10Y3M'], lines: [{ price: 0, title: 'Inversion', color: '--m-red' }] },
      ] },
    { id: 'inflation', label: '🏷️ เงินเฟ้อและดอกเบี้ย', title: 'เงินเฟ้อ ดอกเบี้ยนโยบาย และตลาดแรงงาน',
      note: 'เฟดตั้งเป้าเงินเฟ้อ 2% โดยดู Core PCE เป็นหลัก · Sahm Rule ตั้งแต่ 0.50 ขึ้นไปเป็นสัญญาณเริ่มถดถอย',
      panels: [
        { title: 'เงินเฟ้อเทียบดอกเบี้ยนโยบาย (%)', series: ['FEDFUNDS', 'CPI_YOY', 'COREPCE_YOY'], lines: [{ price: 2, title: 'เป้า 2%', color: '--text-3' }] },
        { title: 'ตลาดแรงงาน', series: ['UNRATE', 'SAHMREALTIME'], lines: [{ price: 0.5, title: 'Sahm 0.50', color: '--m-red' }] },
      ] },
  ];
  const CREDIT_ROWS = ['BAMLC0A0CM', 'BAMLH0A1HYBB', 'BAMLH0A2HYB', 'BAMLH0A3HYC', 'BAMLH0A0HYM2', 'HY_IG'];
  const GROUPS = [
    ['ความตึงเครียดทางการเงิน', ['NFCI', 'STLFSI4']],
    ['ต้นทุนกู้ยืมภาคเอกชน (Effective Yield)', ['BAMLC0A0CMEY', 'BAMLC0A4CBBBEY', 'BAMLH0A1HYBBEY', 'BAMLH0A2HYBEY', 'BAMLH0A3HYCEY', 'BAMLH0A0HYM2EY']],
    ['สภาพคล่อง', ['NETLIQ', 'WALCL', 'RRPONTSYD', 'WTREGEN', 'SP500']],
    ['ธนาคารพาณิชย์', ['WRESBAL', 'DPSACBW027SBOG', 'WLCFLL', 'DRCRELEXFACBS', 'DRCCLACBS', 'DRALACBS']],
    ['ดอกเบี้ยและ Yield Curve', ['FEDFUNDS', 'DGS10', 'DGS2', 'DGS3MO', 'DFII10', 'T10Y2Y', 'T10Y3M']],
    ['เงินเฟ้อ', ['CPI_YOY', 'COREPCE_YOY']],
    ['ตลาดแรงงาน', ['UNRATE', 'SAHMREALTIME', 'PAYEMS_CHG']],
  ];
  const CARDS = ['BAMLH0A0HYM2', 'BAMLC0A0CM', 'FEDFUNDS', 'T10Y2Y', 'NETLIQ', 'COREPCE_YOY', 'WRESBAL', 'WLCFLL', 'DRCRELEXFACBS'];
  let data = { series: {}, recessions: [] }, tab = 'credit', period = '5Y', charts = [];
  const hidden = new Set(TABS.flatMap(t => t.panels.flatMap(p => p.off || [])));
  const S = id => data.series[id] || {};
  const P = id => clean(S(id).points);
  const unit = id => S(id).unit || '';
  function fmt(id, v) {
    if (!isNum(v)) return '—';
    const u = unit(id), digits = META[id]?.digits;
    if (u === 'bps') return `${Math.round(v).toLocaleString('en-US')} bps`;
    if (u === '%') return `${v.toFixed(2)}%`;
    if (u === 'pp') return `${v.toFixed(2)} pp`;
    if (u === 'USD bn') return Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(2)} tn` : `$${v.toFixed(digits ?? 1)} bn`;
    if (u === 'thousand') return `${signed(v, Math.abs(Math.round(v)).toLocaleString('en-US'))}K`;
    return v.toLocaleString('en-US', { minimumFractionDigits: digits ?? 2, maximumFractionDigits: digits ?? 2 });
  }
  function delta(id, days) {
    if (META[id]?.pct) { const v = pctChange(P(id), days); return { v, text: isNum(v) ? signed(v, `${Math.abs(v).toFixed(1)}%`) : '—' }; }
    const v = change(P(id), days), u = unit(id);
    if (!isNum(v)) return { v, text: '—' };
    const a = Math.abs(v);
    const body = u === 'USD bn' ? `$${a.toFixed(META[id]?.digits ?? 1)} bn` : u === 'bps' ? `${Math.round(a)} bps` : u === '%' || u === 'pp' ? `${a.toFixed(2)} pp` : u === 'thousand' ? `${Math.round(a).toLocaleString('en-US')}K` : a.toFixed(META[id]?.digits ?? 2);
    return { v, text: signed(u === 'bps' ? Math.round(v) : v, body) };
  }
  const badge = s => s ? `<span class="macro-badge regime-${s.key}">${esc(s.label)}</span>` : '—';
  function renderPulse() {
    const hy = last(P('BAMLH0A0HYM2')), regime = creditRegime(hy?.[1]), pct5 = percentile(P('BAMLH0A0HYM2'), PERIODS['5Y']);
    $('macro-meter').className = `macro-meter regime-${regime.key}`;
    $('macro-meter').innerHTML = `<span class="eyebrow">Credit Risk Meter</span><strong>${esc(regime.label)}</strong><p>${esc(regime.en)} · US High Yield OAS ${fmt('BAMLH0A0HYM2', hy?.[1])}</p>`
      + `<p>${isNum(pct5) ? `สูงกว่า ${Math.round(pct5)}% ของช่วง 5 ปีล่าสุด` : 'ยังคำนวณเทียบ 5 ปีไม่ได้'}</p>`
      + `<div class="macro-scale" aria-hidden="true">${['normal', 'caution', 'stress', 'crisis'].map(k => `<span class="regime-${k}${k === regime.key ? ' on' : ''}"></span>`).join('')}</div>`
      + `<div class="macro-scale-labels" aria-hidden="true"><span>ปกติ</span><span>400</span><span>500</span><span>700+ bps</span></div>`;
    $('macro-cards').innerHTML = CARDS.map(id => {
      const now = last(P(id)), slow = META[id].slow, d = delta(id, slow ? 365 : 30);
      return `<article class="macro-card"><h3>${esc(META[id].th)}</h3><strong>${fmt(id, now?.[1])}</strong><small>${slow ? '1 ปี' : '1 เดือน'} ${d.text}</small><small>${now ? `ณ ${thDate(now[0])}` : 'ไม่มีข้อมูล'}</small></article>`;
    }).join('');
  }
  function renderTables() {
    const tone = v => !isNum(v) || v === 0 ? '' : v > 0 ? 'worse' : 'better';
    $('macro-credit-table').innerHTML = '<thead><tr><th scope="col">อันดับเครดิต</th><th scope="col">ล่าสุด</th><th scope="col">1 เดือน</th><th scope="col">1 ปี</th><th scope="col">เฉลี่ย 1 ปี</th><th scope="col">สูงสุด 52 สัปดาห์</th><th scope="col">Percentile 5 ปี</th><th scope="col">สถานะ</th></tr></thead><tbody>'
      + CREDIT_ROWS.map(id => {
        const now = last(P(id)), m = delta(id, 30), y = delta(id, 365), st = stats(P(id), 365), pc = percentile(P(id), PERIODS['5Y']);
        return `<tr><th scope="row">${esc(META[id].th)}<small>${now ? `ณ ${thDate(now[0])}` : ''}</small></th><td>${fmt(id, now?.[1])}</td><td class="${tone(m.v)}">${m.text}</td><td class="${tone(y.v)}">${y.text}</td><td>${fmt(id, st.avg)}</td><td>${fmt(id, st.high)}</td><td>${isNum(pc) ? Math.round(pc) : '—'}</td><td>${badge(percentileStatus(pc))}</td></tr>`;
      }).join('') + '</tbody>';
    $('macro-indicator-table').innerHTML = '<thead><tr><th scope="col">ตัวชี้วัด</th><th scope="col">ล่าสุด</th><th scope="col">1 เดือน</th><th scope="col">1 ปี</th><th scope="col">เฉลี่ย 5 ปี</th><th scope="col">สัญญาณ</th><th scope="col">ข้อมูล ณ</th></tr></thead><tbody>'
      + GROUPS.map(([name, ids]) => `<tr class="macro-group"><th scope="colgroup" colspan="7">${esc(name)}</th></tr>` + ids.map(id => {
        const now = last(P(id));
        return `<tr><th scope="row">${esc(META[id].th)}</th><td>${fmt(id, now?.[1])}</td><td>${delta(id, 30).text}</td><td>${delta(id, 365).text}</td><td>${fmt(id, stats(P(id), PERIODS['5Y']).avg)}</td><td>${badge(signal(id, now?.[1], P(id)))}</td><td>${now ? thDate(now[0]) : '—'}</td></tr>`;
      }).join('')).join('') + '</tbody>';
  }
  const tint = (panel, id) => panel.colors?.[id] || META[id].color; // a panel may recolour a series it shares with another tab
  function drawPanel(panel, index) {
    const box = document.querySelector(`[data-panel="${index}"]`), el = box.querySelector('.macro-chart'), tip = box.querySelector('.macro-tooltip');
    const end = panel.series.map(id => last(P(id))?.[0]).filter(Boolean).sort().at(-1);
    const shown = panel.series.filter(id => !hidden.has(id)).map(id => ({ id, rows: end ? (PERIODS[period] > 730 ? weekly : clean)(windowed(P(id), PERIODS[period], end)) : [] })).filter(s => s.rows.length > 1);
    box.querySelector('.macro-empty').hidden = shown.length > 0;
    el.hidden = !shown.length;
    if (!shown.length) return;
    const LW = globalThis.LightweightCharts, style = getComputedStyle(document.body), color = key => style.getPropertyValue(key).trim();
    const useLeft = shown.some(s => panel.left?.includes(s.id));
    const chart = LW.createChart(el, {
      autoSize: true, layout: { attributionLogo: false, background: { type: 'solid', color: color('--bg') }, textColor: color('--text-3'), fontFamily: style.fontFamily },
      grid: { vertLines: { visible: false }, horzLines: { color: color('--grid') } },
      timeScale: { borderColor: color('--border'), rightOffset: 2, minBarSpacing: 0.2 },
      rightPriceScale: { borderColor: color('--border'), visible: shown.some(s => !panel.left?.includes(s.id)) }, leftPriceScale: { borderColor: color('--border'), visible: useLeft },
      crosshair: { mode: LW.CrosshairMode.Normal },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }, handleScale: { mouseWheel: false, pinch: true },
    });
    charts.push(chart);
    const bandDays = [...new Set(shown.flatMap(s => s.rows.map(r => r[0])))].filter(d => inRecession(d, data.recessions)).sort();
    if (bandDays.length) {
      const band = chart.addSeries(LW.HistogramSeries, { priceScaleId: 'recession', color: 'rgba(160,160,166,.22)', priceLineVisible: false, lastValueVisible: false });
      chart.priceScale('recession').applyOptions({ scaleMargins: { top: 0, bottom: 0 }, visible: false });
      band.setData(bandDays.map(time => ({ time, value: 1 })));
    }
    shown.forEach((s, i) => {
      const line = chart.addSeries(LW.LineSeries, { color: color(tint(panel, s.id)), lineWidth: 2, priceLineVisible: false, lastValueVisible: true,
        priceScaleId: panel.left?.includes(s.id) ? 'left' : 'right', priceFormat: { type: 'custom', minMove: 0.001, formatter: v => fmt(s.id, v).replace(' bps', '') } });
      line.setData(s.rows.map(r => ({ time: r[0], value: r[1] })));
      if (!i) (panel.lines || []).forEach(l => line.createPriceLine({ price: l.price, color: color(l.color), lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false, title: l.title }));
    });
    chart.timeScale().fitContent();
    const show = param => {
      const t = param.time, day = typeof t === 'string' ? t : t && typeof t === 'object' ? `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}` : null;
      if (!day || !param.point || param.point.x < 0 || param.point.y < 0) { tip.hidden = true; return; }
      tip.innerHTML = `<b>${thDate(day)}</b>` + shown.map(s => `<p style="--series-color:${color(tint(panel, s.id))}"><span>${esc(META[s.id].short)}</span><span>${fmt(s.id, at(s.rows, day)?.[1])}</span></p>`).join('');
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
    $('macro-tab-title').textContent = current.title;
    $('macro-tab-note').textContent = current.note;
    $('macro-panels').innerHTML = current.panels.map((p, i) => `<div class="macro-panel" data-panel="${i}"><h3>${esc(p.title)}</h3><div class="macro-legend">`
      + p.series.map(id => `<button type="button" data-toggle="${id}" aria-pressed="${!hidden.has(id)}" style="--series-color:${style.getPropertyValue(tint(p, id)).trim()}"><i></i>${esc(META[id].short)} ${fmt(id, last(P(id))?.[1])}</button>`).join('')
      + `</div><div class="macro-plot"><div class="macro-chart"></div><div class="macro-tooltip" hidden></div><div class="macro-empty" hidden>ไม่มีข้อมูลสำหรับชุดที่เลือก</div></div></div>`).join('');
    document.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.toggle; if (hidden.has(id)) hidden.delete(id); else hidden.add(id); renderCharts(); }));
    current.panels.forEach(drawPanel);
  }
  function renderHeader() {
    const dates = Object.values(data.series).map(s => s.asOf).filter(Boolean).sort(), newest = dates.at(-1);
    const age = newest ? Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(newest)) / DAY) : null;
    $('macro-asof').innerHTML = newest ? `ข้อมูลล่าสุด ณ ${thDate(newest)}${age > 10 ? ` <span class="macro-stale">· ล่าช้า ${age} วัน</span>` : ''}` : 'ยังไม่มีข้อมูล';
    const kept = (data.kept || []).length;
    $('macro-status').textContent = `ที่มา: ${(data.sources || []).join(' / ') || 'FRED'} · ${Object.keys(data.series).length} ชุดข้อมูล${kept ? ` · ${kept} ชุดใช้ข้อมูลรอบก่อนหน้า` : ''} · ข้อมูลรายเดือนและรายสัปดาห์ออกช้ากว่าข้อมูลรายวัน`;
  }
  async function load() {
    try {
      const r = await fetch(`data/macro.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error('load');
      const json = await r.json();
      if (!json || typeof json.series !== 'object') throw new Error('invalid');
      data = json;
      $('macro-tabs').innerHTML = TABS.map(t => `<button type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}">${esc(t.label)}</button>`).join('');
      document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; document.querySelectorAll('[data-tab]').forEach(el => el.setAttribute('aria-selected', String(el === b))); renderCharts(); }));
      document.querySelectorAll('[data-period]').forEach(b => b.addEventListener('click', () => { period = b.dataset.period; document.querySelectorAll('[data-period]').forEach(el => el.setAttribute('aria-pressed', String(el === b))); renderCharts(); }));
      renderHeader(); renderPulse(); renderCharts(); renderTables();
    } catch {
      $('macro-status').textContent = 'โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่';
      $('macro-asof').textContent = 'ไม่สามารถอ่านข้อมูล';
    }
  }
  if ($('macro-status')) { // energy.html and fx.html load this file only for the shared helpers
    document.addEventListener('themechange', () => { if (data) renderCharts(); }); // chart canvases keep the colours they were drawn with
    load();
  }
})();
