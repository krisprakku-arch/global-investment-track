(function () {
  'use strict';
  const M = globalThis.MacroDesk;
  const { PERIODS, clean, shift, last, at, windowed, change, pctChange, percentile, weekly } = M;
  const isNum = n => typeof n === 'number' && Number.isFinite(n);
  // Refining margin level against its own 5-year range (percentile 0-100).
  function marginStatus(p) {
    if (!isNum(p)) return { key: 'unknown', label: 'ไม่มีข้อมูล', en: 'No data' };
    if (p >= 85) return { key: 'high', label: 'สูงมาก', en: 'Very high' };
    if (p >= 60) return { key: 'above', label: 'สูงกว่าปกติ', en: 'Above normal' };
    if (p <= 15) return { key: 'low', label: 'ต่ำ', en: 'Low' };
    return { key: 'normal', label: 'ปกติ', en: 'Normal' };
  }
  // Last observation of the previous calendar year, the base for year-to-date changes.
  function yearStart(pts) {
    const now = last(pts);
    return now ? at(pts, `${Number(now[0].slice(0, 4)) - 1}-12-31`, 10) : null;
  }
  function ytd(pts, pct) {
    const now = last(pts), base = yearStart(pts);
    if (!now || !base) return null;
    if (!pct) return now[1] - base[1];
    return base[1] !== 0 ? (now[1] / base[1] - 1) * 100 : null;
  }
  // Average of the same week in each of the previous `years` years; null unless every year has a reading.
  function seasonalAverage(pts, years = 5) {
    const now = last(pts);
    if (!now) return null;
    const values = [];
    for (let k = 1; k <= years; k += 1) {
      const hit = at(pts, `${Number(now[0].slice(0, 4)) - k}${now[0].slice(4)}`, 10);
      if (!hit) return null;
      values.push(hit[1]);
    }
    return values.reduce((a, b) => a + b, 0) / years;
  }
  function vsSeasonal(pts, years = 5) {
    const now = last(pts), avg = seasonalAverage(pts, years);
    return now && isNum(avg) && avg !== 0 ? (now[1] / avg - 1) * 100 : null;
  }
  // Mean of the readings in one calendar year; null when the year has fewer than 20 readings.
  function yearAverage(pts, year) {
    const values = clean(pts).filter(p => p[0].startsWith(`${year}-`)).map(p => p[1]);
    return values.length >= 20 ? values.reduce((a, b) => a + b, 0) / values.length : null;
  }
  // Latest reading as a percentage of the previous calendar year's average.
  function shareOfNormal(pts) {
    const now = last(pts), avg = now ? yearAverage(pts, Number(now[0].slice(0, 4)) - 1) : null;
    return now && isNum(avg) && avg > 0 ? now[1] / avg * 100 : null;
  }
  // Ship traffic through a passage against the previous year's average (percent).
  function flowStatus(share) {
    if (!isNum(share)) return { key: 'unknown', label: 'ไม่มีข้อมูล', en: 'No data' };
    if (share >= 80) return { key: 'normal', label: 'ปกติ', en: 'Normal' };
    if (share >= 50) return { key: 'caution', label: 'ลดลง', en: 'Reduced' };
    if (share >= 20) return { key: 'stress', label: 'ติดขัดมาก', en: 'Severely restricted' };
    return { key: 'crisis', label: 'หยุดชะงัก', en: 'Halted' };
  }
  // Effect of one driver on crude oil prices: 1 = supports, -1 = pressures, 0 = neutral, null = no data.
  // Stocks and production are 4-week % changes, the crack spread a 1-month change in USD/bbl, DXY a 1-month % change.
  const DRIVER_RULES = { WCESTUS1: { step: 1, sign: -1 }, WCRFPUS2: { step: 1, sign: -1 }, CRACK321: { step: 2, sign: 1 }, DXY: { step: 0.5, sign: -1 } };
  // Hormuz is judged on its level (tankers as % of the previous year's average): a passage that stays blocked
  // keeps supporting prices even when traffic stops falling, and normal traffic is neutral, never a pressure.
  const HORMUZ_NORMAL = 80;
  function driver(id, move) {
    if (!isNum(move)) return null;
    if (id === 'HORMUZ_TANKER') return move < HORMUZ_NORMAL ? 1 : 0;
    const rule = DRIVER_RULES[id];
    if (!rule) return null;
    const m = Math.round(move * 1e6) / 1e6;
    return m >= rule.step ? rule.sign : m <= -rule.step ? -rule.sign : 0;
  }
  function bias(scores) {
    const known = scores.filter(isNum);
    if (!known.length) return { key: 'unknown', label: 'ไม่มีข้อมูล', en: 'No data' };
    const sum = known.reduce((a, b) => a + b, 0);
    if (sum >= 2) return { key: 'support', label: 'ปัจจัยหนุนน้ำมัน', en: 'Drivers supportive' };
    if (sum <= -2) return { key: 'pressure', label: 'ปัจจัยกดดันน้ำมัน', en: 'Drivers under pressure' };
    return { key: 'mixed', label: 'ปัจจัยผสม', en: 'Mixed drivers' };
  }
  globalThis.EnergyDesk = { marginStatus, yearStart, ytd, seasonalAverage, vsSeasonal, yearAverage, shareOfNormal, flowStatus, driver, bias };
  if (typeof document === 'undefined') return;

  const DAY = 86400000;
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const signed = (v, text) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${text}`;
  const thDate = d => { const [y, m, dd] = d.split('-'); return `${Number(dd)}/${Number(m)}/${y}`; };
  const META = {
    BRENT: { th: 'น้ำมันดิบ Brent', short: 'Brent', color: '--m-blue', pct: true },
    WTI: { th: 'น้ำมันดิบ WTI', short: 'WTI', color: '--m-orange', pct: true },
    BRENT_WTI: { th: 'ส่วนต่าง Brent − WTI', short: 'Brent−WTI', color: '--m-yellow' },
    NATGAS: { th: 'ก๊าซธรรมชาติ Henry Hub (สหรัฐฯ)', short: 'Henry Hub', color: '--m-green', pct: true },
    TTF: { th: 'ก๊าซธรรมชาติ TTF (ยุโรป)', short: 'TTF', color: '--m-purple', pct: true },
    CRACK321: { th: 'ค่าการกลั่น 3:2:1', short: '3:2:1', color: '--m-blue' },
    CRACK_GAS: { th: 'ส่วนต่างเบนซิน', short: 'เบนซิน', color: '--m-green' },
    CRACK_DIESEL: { th: 'ส่วนต่างดีเซล', short: 'ดีเซล', color: '--m-orange' },
    WCESTUS1: { th: 'สต็อกน้ำมันดิบเชิงพาณิชย์', short: 'น้ำมันดิบ', color: '--m-blue' },
    WCSSTUS1: { th: 'น้ำมันสำรองเชิงยุทธศาสตร์ (SPR)', short: 'SPR', color: '--m-purple' },
    WGTSTUS1: { th: 'สต็อกเบนซิน', short: 'เบนซิน', color: '--m-green' },
    WDISTUS1: { th: 'สต็อกดีเซลและน้ำมันกลั่น (Distillate)', short: 'Distillate', color: '--m-orange' },
    WCRFPUS2: { th: 'การผลิตน้ำมันดิบสหรัฐฯ', short: 'การผลิต', color: '--m-yellow' },
    WPULEUS3: { th: 'อัตราการใช้กำลังการกลั่น', short: 'ใช้กำลังการกลั่น', color: '--m-red' },
    HORMUZ_TANKER: { th: 'ช่องแคบฮอร์มุซ', short: 'เรือบรรทุกน้ำมัน', color: '--m-orange' },
    HORMUZ_TOTAL: { th: 'ฮอร์มุซ: เรือทั้งหมด', short: 'เรือทั้งหมด', color: '--m-blue' },
    HORMUZ_CAP: { th: 'ฮอร์มุซ: ระวางเรือบรรทุกน้ำมัน', short: 'ระวางเรือบรรทุกน้ำมัน', color: '--m-purple' },
    HORMUZ_AIS_TANKER: { th: 'ช่องแคบฮอร์มุซ (สัญญาณ AIS ล่าสุด)', short: 'เรือบรรทุกน้ำมัน (AIS)', color: '--m-red' },
    HORMUZ_AIS_TOTAL: { th: 'ฮอร์มุซ: เรือทั้งหมด (AIS)', short: 'เรือทั้งหมด (AIS)', color: '--m-yellow' },
    BABELMANDEB_TANKER: { th: 'ช่องแคบบับเอลมันเดบ (ทะเลแดง)', short: 'บับเอลมันเดบ', color: '--m-red' },
    SUEZ_TANKER: { th: 'คลองสุเอซ', short: 'คลองสุเอซ', color: '--m-blue' },
    CAPE_TANKER: { th: 'แหลมกู๊ดโฮป', short: 'แหลมกู๊ดโฮป', color: '--m-green' },
  };
  // Drivers of crude oil prices, scored by `driver`. `days` is the look-back; `pct` a % change; `share` a level against last year.
  const DRIVERS = [
    { id: 'WCESTUS1', name: 'สต็อกน้ำมันดิบสหรัฐฯ', days: 28, span: '4 สัปดาห์', pct: true, why: 'สต็อกที่ลดลงแปลว่าความต้องการใช้มากกว่าน้ำมันที่เข้าตลาด ตลาดตึงตัวจึงหนุนราคา สต็อกที่เพิ่มขึ้นให้ผลตรงข้าม' },
    { id: 'WCRFPUS2', name: 'การผลิตน้ำมันดิบสหรัฐฯ', days: 28, span: '4 สัปดาห์', pct: true, why: 'สหรัฐฯ เป็นผู้ผลิตน้ำมันดิบรายใหญ่ที่สุดของโลก การผลิตที่เพิ่มขึ้นเติมน้ำมันเข้าตลาดและกดราคา' },
    { id: 'CRACK321', name: 'ค่าการกลั่น 3:2:1', days: 30, span: '1 เดือน', why: 'ค่าการกลั่นที่สูงขึ้นแปลว่าความต้องการน้ำมันสำเร็จรูปแข็งแรง โรงกลั่นจึงซื้อน้ำมันดิบมากลั่นเพิ่ม' },
    { id: 'DXY', name: 'ดัชนีดอลลาร์ (DXY)', days: 30, span: '1 เดือน', pct: true, why: 'น้ำมันซื้อขายเป็นดอลลาร์ ดอลลาร์แข็งทำให้น้ำมันแพงขึ้นสำหรับผู้ซื้อสกุลอื่น ความต้องการจึงลดลง' },
    { id: 'HORMUZ_TANKER', name: 'เรือบรรทุกน้ำมันผ่านช่องแคบฮอร์มุซ', share: true, why: 'น้ำมันประมาณหนึ่งในห้าที่โลกใช้ต้องผ่านช่องแคบนี้ เรือที่ผ่านน้อยกว่าปกติเพิ่มความเสี่ยงน้ำมันขาดตลาด' },
  ];
  const EFFECT = { 1: { key: 'support', label: 'หนุน' }, '-1': { key: 'pressure', label: 'กดดัน' }, 0: { key: 'neutral', label: 'เป็นกลาง' } };
  const TABS = [
    { id: 'price', label: '🛢️ ราคาน้ำมันและก๊าซ', title: 'ราคาน้ำมันดิบและก๊าซธรรมชาติ',
      note: 'Brent สะท้อนตลาดโลก ส่วน WTI สะท้อนตลาดสหรัฐฯ · ส่วนต่าง Brent − WTI ที่กว้างขึ้นมักหนุนการส่งออกน้ำมันของสหรัฐฯ · กดชื่อชุดข้อมูลเพื่อเปิด/ปิดเส้น',
      panels: [
        { title: 'น้ำมันดิบ Brent และ WTI (ดอลลาร์/บาร์เรล)', series: ['BRENT', 'WTI'] },
        { title: 'ส่วนต่าง Brent − WTI (ดอลลาร์/บาร์เรล)', series: ['BRENT_WTI'], lines: [{ price: 0, title: '0', color: '--text-3' }] },
        { title: 'ก๊าซธรรมชาติ: Henry Hub ดอลลาร์/MMBtu (แกนขวา) เทียบ TTF ยูโร/MWh (แกนซ้าย)', series: ['NATGAS', 'TTF'], left: ['TTF'] },
      ] },
    { id: 'crack', label: '⚙️ ค่าการกลั่น', title: 'ค่าการกลั่นและส่วนต่างผลิตภัณฑ์ (Crack Spreads)',
      note: 'ส่วนต่างดีเซลสะท้อนภาคขนส่งและอุตสาหกรรม ส่วนต่างเบนซินสะท้อนการเดินทางของผู้บริโภค · ค่าที่สูงหมายถึงกำไรขั้นต้นของโรงกลั่นสูง',
      panels: [
        { title: 'ค่าการกลั่น (ดอลลาร์/บาร์เรล)', series: ['CRACK321', 'CRACK_GAS', 'CRACK_DIESEL'], lines: [{ price: 0, title: '0', color: '--text-3' }] },
        { title: 'อัตราการใช้กำลังการกลั่นของสหรัฐฯ (%)', series: ['WPULEUS3'] },
      ] },
    { id: 'stocks', label: '📦 สต็อกและการผลิต', title: 'สต็อกน้ำมันและการผลิตของสหรัฐฯ',
      note: 'สต็อกที่ลดลงต่อเนื่องสะท้อนตลาดตึงตัวและมักหนุนราคา · ข้อมูลรายสัปดาห์ ออกช้ากว่าราคาประมาณ 1 สัปดาห์',
      panels: [
        { title: 'สต็อกน้ำมันดิบ (ล้านบาร์เรล)', series: ['WCESTUS1', 'WCSSTUS1'] },
        { title: 'สต็อกน้ำมันสำเร็จรูป (ล้านบาร์เรล)', series: ['WGTSTUS1', 'WDISTUS1'] },
        { title: 'การผลิตน้ำมันดิบ (ล้านบาร์เรล/วัน)', series: ['WCRFPUS2'] },
      ] },
  ];
  TABS.push({ id: 'ships', label: '🚢 เส้นทางเดินเรือ', title: 'เรือผ่านช่องแคบฮอร์มุซและเส้นทางยุทธศาสตร์',
    note: 'จำนวนเรือเฉลี่ย 7 วัน · ข้อมูล IMF PortWatch ออกช้าประมาณ 1 สัปดาห์ ส่วนเส้น AIS นับเรือพาณิชย์ที่ข้ามช่องแคบถึงเมื่อวาน ด้วยวิธีนับที่ต่างกันจึงเทียบระดับกันตรง ๆ ไม่ได้ · เรือที่ผ่านแหลมกู๊ดโฮปเพิ่มขึ้นมักหมายถึงการเลี่ยงทะเลแดง',
    panels: [
      { title: 'เรือผ่านช่องแคบฮอร์มุซ (ลำ/วัน)', series: ['HORMUZ_TANKER', 'HORMUZ_TOTAL', 'HORMUZ_AIS_TOTAL'] },
      { title: 'ระวางเรือบรรทุกน้ำมันผ่านฮอร์มุซ (ล้านตันน้ำหนักบรรทุก/วัน)', series: ['HORMUZ_CAP'] },
      { title: 'เรือบรรทุกน้ำมันผ่านเส้นทางอื่น (ลำ/วัน)', series: ['BABELMANDEB_TANKER', 'SUEZ_TANKER', 'CAPE_TANKER'] },
    ] });
  const SHIP_ROWS = [['HORMUZ_TANKER', 'HORMUZ_TOTAL'], ['HORMUZ_AIS_TANKER', 'HORMUZ_AIS_TOTAL'], ['BABELMANDEB_TANKER', 'BABELMANDEB_TOTAL'], ['SUEZ_TANKER', 'SUEZ_TOTAL'], ['CAPE_TANKER', 'CAPE_TOTAL']];
  const PRICE_ROWS = ['BRENT', 'WTI', 'BRENT_WTI', 'NATGAS', 'TTF', 'CRACK321', 'CRACK_GAS', 'CRACK_DIESEL'];
  const STOCK_ROWS = ['WCESTUS1', 'WCSSTUS1', 'WGTSTUS1', 'WDISTUS1', 'WCRFPUS2', 'WPULEUS3'];
  const CARDS = ['BRENT', 'WTI', 'BRENT_WTI', 'NATGAS', 'CRACK_DIESEL', 'WCESTUS1'];
  let data = { series: {} }, tab = 'price', period = '3Y', charts = [];
  const hidden = new Set();
  let dollar = null; // DXY comes from the macro file; the energy files do not carry it
  const S = id => (id === 'DXY' ? dollar : data.series[id]) || {};
  const P = id => clean(S(id).points);
  const unit = id => S(id).unit || '';
  function fmt(id, v, sign) {
    if (!isNum(v)) return '—';
    const u = unit(id), a = Math.abs(v), lead = sign ? (v > 0 ? '+' : v < 0 ? '−' : '') : v < 0 ? '−' : '';
    if (u === 'USD/bbl') return `${lead}$${a.toFixed(2)}`;
    if (u === 'USD/MMBtu') return `${lead}$${a.toFixed(3)}`;
    if (u === 'EUR/MWh') return `${lead}€${a.toFixed(2)}`;
    if (u === 'M bbl') return `${lead}${a.toFixed(1)}M bbl`;
    if (u === 'M b/d') return `${lead}${a.toFixed(2)}M b/d`;
    if (u === 'ships/day') return `${lead}${a.toFixed(1)} ลำ/วัน`;
    if (u === 'M dwt/day') return `${lead}${a.toFixed(2)}M dwt`;
    if (u === '%') return sign ? `${lead}${a.toFixed(1)} pp` : `${v.toFixed(1)}%`;
    return `${lead}${a.toFixed(2)}`;
  }
  const pctText = v => isNum(v) ? signed(v, `${Math.abs(v).toFixed(1)}%`) : '—';
  function delta(id, days) {
    if (META[id]?.pct) { const v = pctChange(P(id), days); return { v, text: pctText(v) }; }
    const v = change(P(id), days);
    return { v, text: fmt(id, v, true) };
  }
  function ytdDelta(id) {
    const v = ytd(P(id), META[id].pct);
    return { v, text: META[id].pct ? pctText(v) : fmt(id, v, true) };
  }
  const tone = v => !isNum(v) || v === 0 ? '' : v > 0 ? 'up' : 'down';
  const cell = d => `<td class="${tone(d.v)}">${d.text}</td>`;
  // The move each driver is scored on, and the text shown for it.
  function driverMove(d) {
    if (d.share) { const v = shareOfNormal(P(d.id)); return { v, text: isNum(v) ? `${Math.round(v)}% ของค่าเฉลี่ยปีก่อน` : '—' }; }
    const v = (d.pct ? pctChange : change)(P(d.id), d.days);
    return { v, text: isNum(v) ? `${d.span} ${d.pct ? signed(v, `${Math.abs(v).toFixed(2)}%`) : fmt(d.id, v, true)}` : '—' };
  }
  function renderDrivers() {
    const rows = DRIVERS.map(d => { const m = driverMove(d); return { d, m, score: driver(d.id, m.v) }; });
    const scores = rows.map(r => r.score), view = bias(scores);
    $('energy-meter').className = `macro-meter energy-${view.key}`;
    $('energy-meter').innerHTML = `<span class="eyebrow">Oil Price Drivers</span><strong>${esc(view.label)}</strong>`
      + `<p>${esc(view.en)} · หนุน ${scores.filter(s => s === 1).length} · กดดัน ${scores.filter(s => s === -1).length} จาก ${scores.filter(isNum).length} ปัจจัย</p>`
      + `<p>WTI ${fmt('WTI', last(P('WTI'))?.[1])} · 1 เดือน ${delta('WTI', 30).text}</p>`;
    $('energy-drivers').innerHTML = '<thead><tr><th scope="col">ปัจจัย</th><th scope="col">ล่าสุด</th><th scope="col">การเปลี่ยนแปลง</th><th scope="col">ผลต่อราคาน้ำมัน</th><th scope="col">เหตุผล</th></tr></thead><tbody>'
      + rows.map(({ d, m, score }) => {
        const now = last(P(d.id)), effect = EFFECT[score];
        return `<tr><th scope="row">${esc(d.name)}<small>${now ? `ณ ${thDate(now[0])}` : 'ไม่มีข้อมูล'}</small></th><td>${fmt(d.id, now?.[1])}</td><td>${m.text}</td>`
          + `<td>${effect ? `<span class="macro-badge energy-${effect.key}">${effect.label}</span>` : '—'}</td><td>${esc(d.why)}</td></tr>`;
      }).join('') + '</tbody>';
  }
  function renderPulse() {
    const now = last(P('CRACK321')), pct5 = percentile(P('CRACK321'), PERIODS['5Y']), status = marginStatus(pct5);
    $('energy-margin').className = `macro-meter energy-margin level-${status.key}`;
    $('energy-margin').innerHTML = `<span class="eyebrow">Refining Margin</span><strong>${esc(status.label)}</strong><p>${esc(status.en)} · ค่าการกลั่น 3:2:1 ${fmt('CRACK321', now?.[1])}/บาร์เรล</p>`
      + `<p>${isNum(pct5) ? `สูงกว่า ${Math.round(pct5)}% ของช่วง 5 ปีล่าสุด` : 'ยังคำนวณเทียบ 5 ปีไม่ได้'}</p>`
      + `<div class="macro-scale" aria-hidden="true">${['low', 'normal', 'above', 'high'].map(k => `<span class="level-${k}${k === status.key ? ' on' : ''}"></span>`).join('')}</div>`
      + `<div class="macro-scale-labels" aria-hidden="true"><span>ต่ำ</span><span>ปกติ</span><span>สูงกว่าปกติ</span><span>สูงมาก</span></div>`;
    $('energy-cards').innerHTML = CARDS.map(id => {
      const point = last(P(id)), weekly = S(id).freq === 'W', d = delta(id, weekly ? 7 : 30);
      return `<article class="macro-card"><h3>${esc(META[id].th)}</h3><strong>${fmt(id, point?.[1])}</strong><small>${weekly ? '1 สัปดาห์' : '1 เดือน'} ${d.text}</small><small>${point ? `ณ ${thDate(point[0])}` : 'ไม่มีข้อมูล'}</small></article>`;
    }).join('');
  }
  function renderTables() {
    $('energy-price-table').innerHTML = '<thead><tr><th scope="col">รายการ</th><th scope="col">ล่าสุด</th><th scope="col">1 วัน</th><th scope="col">1 สัปดาห์</th><th scope="col">1 เดือน</th><th scope="col">ตั้งแต่ต้นปี</th><th scope="col">1 ปี</th><th scope="col">Percentile 5 ปี</th></tr></thead><tbody>'
      + PRICE_ROWS.map(id => {
        const now = last(P(id)), pc = percentile(P(id), PERIODS['5Y']);
        return `<tr><th scope="row">${esc(META[id].th)}<small>${now ? `ณ ${thDate(now[0])}` : ''}</small></th><td>${fmt(id, now?.[1])}</td>${cell(delta(id, 1))}${cell(delta(id, 7))}${cell(delta(id, 30))}${cell(ytdDelta(id))}${cell(delta(id, 365))}<td>${isNum(pc) ? Math.round(pc) : '—'}</td></tr>`;
      }).join('') + '</tbody>';
    $('energy-stock-table').innerHTML = '<thead><tr><th scope="col">รายการ</th><th scope="col">ล่าสุด</th><th scope="col">1 สัปดาห์</th><th scope="col">1 ปี</th><th scope="col">เฉลี่ย 5 ปี</th><th scope="col">เทียบเฉลี่ย 5 ปี</th><th scope="col">ข้อมูล ณ</th></tr></thead><tbody>'
      + STOCK_ROWS.map(id => {
        const now = last(P(id)), vs = vsSeasonal(P(id));
        return `<tr><th scope="row">${esc(META[id].th)}</th><td>${fmt(id, now?.[1])}</td>${cell(delta(id, 7))}${cell(delta(id, 365))}<td>${fmt(id, seasonalAverage(P(id)))}</td><td class="${tone(vs)}">${pctText(vs)}</td><td>${now ? thDate(now[0]) : '—'}</td></tr>`;
      }).join('') + '</tbody>';
  }
  function renderShips() {
    const pts = P('HORMUZ_TANKER'), now = last(pts), share = shareOfNormal(pts), status = flowStatus(share), year = now ? Number(now[0].slice(0, 4)) - 1 : null;
    const ais = last(P('HORMUZ_AIS_TOTAL'));
    $('energy-hormuz').className = `macro-meter regime-${status.key}`;
    $('energy-hormuz').innerHTML = `<span class="eyebrow">Strait of Hormuz</span><strong>${esc(status.label)}</strong>`
      + (now ? `<p>${esc(status.en)} · เรือบรรทุกน้ำมัน ${fmt('HORMUZ_TANKER', now[1])} (เฉลี่ย 7 วัน ณ ${thDate(now[0])})</p>`
        + `<p>${isNum(share) ? `คิดเป็น ${Math.round(share)}% ของค่าเฉลี่ยปี ${year} (${fmt('HORMUZ_TANKER', yearAverage(pts, year))})` : 'ยังเทียบกับปีก่อนหน้าไม่ได้'}</p>` : '<p>ยังไม่มีข้อมูลเรือผ่านช่องแคบ</p>')
      + (ais ? `<p>สัญญาณ AIS ล่าสุด: เรือพาณิชย์ทั้งหมด ${fmt('HORMUZ_AIS_TOTAL', ais[1])} (เฉลี่ย 7 วัน ณ ${thDate(ais[0])})</p>` : '');
    $('energy-ship-table').innerHTML = '<thead><tr><th scope="col">เส้นทาง</th><th scope="col">เรือบรรทุกน้ำมัน</th><th scope="col">เรือทั้งหมด</th><th scope="col">1 เดือน</th><th scope="col">เฉลี่ยปีก่อน</th><th scope="col">เทียบปีก่อน</th><th scope="col">สถานะ</th><th scope="col">ข้อมูล ณ</th></tr></thead><tbody>'
      + SHIP_ROWS.map(([tanker, total]) => {
        const t = last(P(tanker)), sh = shareOfNormal(P(tanker)), st = flowStatus(sh);
        const avg = t ? yearAverage(P(tanker), Number(t[0].slice(0, 4)) - 1) : null;
        return `<tr><th scope="row">${esc(META[tanker].th)}${t ? '' : '<small>รอข้อมูลจากแหล่งที่มา</small>'}</th><td>${fmt(tanker, t?.[1])}</td><td>${fmt(total, last(P(total))?.[1])}</td>${cell(delta(tanker, 30))}<td>${fmt(tanker, avg)}</td><td>${isNum(sh) ? `${Math.round(sh)}%` : '—'}</td><td>${isNum(sh) ? `<span class="macro-badge regime-${st.key}">${esc(st.label)}</span>` : '—'}</td><td>${t ? thDate(t[0]) : '—'}</td></tr>`;
      }).join('') + '</tbody>';
  }
  function drawPanel(panel, index) {
    const box = document.querySelector(`[data-panel="${index}"]`), el = box.querySelector('.macro-chart'), tip = box.querySelector('.macro-tooltip');
    const end = panel.series.map(id => last(P(id))?.[0]).filter(Boolean).sort().at(-1);
    const shown = panel.series.filter(id => !hidden.has(id)).map(id => ({ id, rows: end ? (PERIODS[period] > 730 ? weekly : clean)(windowed(P(id), PERIODS[period], end)) : [] })).filter(s => s.rows.length > 1);
    box.querySelector('.macro-empty').hidden = shown.length > 0;
    el.hidden = !shown.length;
    if (!shown.length) return;
    const LW = globalThis.LightweightCharts, style = getComputedStyle(document.body), color = key => style.getPropertyValue(key).trim();
    const chart = LW.createChart(el, {
      autoSize: true, layout: { attributionLogo: false, background: { type: 'solid', color: color('--bg') }, textColor: color('--text-3'), fontFamily: style.fontFamily },
      grid: { vertLines: { visible: false }, horzLines: { color: color('--grid') } },
      timeScale: { borderColor: color('--border'), rightOffset: 2, minBarSpacing: 0.2 },
      rightPriceScale: { borderColor: color('--border'), visible: shown.some(s => !panel.left?.includes(s.id)) },
      leftPriceScale: { borderColor: color('--border'), visible: shown.some(s => panel.left?.includes(s.id)) },
      crosshair: { mode: LW.CrosshairMode.Normal },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }, handleScale: { mouseWheel: false, pinch: true },
    });
    charts.push(chart);
    shown.forEach((s, i) => {
      const line = chart.addSeries(LW.LineSeries, { color: color(META[s.id].color), lineWidth: 2, priceLineVisible: false, lastValueVisible: true,
        priceScaleId: panel.left?.includes(s.id) ? 'left' : 'right', priceFormat: { type: 'custom', minMove: 0.001, formatter: v => fmt(s.id, v).replace(/M bbl|M b\/d| ลำ\/วัน|M dwt/, '') } });
      line.setData(s.rows.map(r => ({ time: r[0], value: r[1] })));
      if (!i) (panel.lines || []).forEach(l => line.createPriceLine({ price: l.price, color: color(l.color), lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false, title: l.title }));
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
    $('energy-tab-title').textContent = current.title;
    $('energy-tab-note').textContent = current.note;
    $('energy-panels').innerHTML = current.panels.map((p, i) => `<div class="macro-panel" data-panel="${i}"><h3>${esc(p.title)}</h3><div class="macro-legend">`
      + p.series.map(id => `<button type="button" data-toggle="${id}" aria-pressed="${!hidden.has(id)}" style="--series-color:${style.getPropertyValue(META[id].color).trim()}"><i></i>${esc(META[id].short)} ${fmt(id, last(P(id))?.[1])}</button>`).join('')
      + `</div><div class="macro-plot"><div class="macro-chart"></div><div class="macro-tooltip" hidden></div><div class="macro-empty" hidden>ยังไม่มีข้อมูลชุดนี้ จะแสดงเมื่อแหล่งข้อมูลตอบกลับ</div></div></div>`).join('');
    document.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => { const id = b.dataset.toggle; if (hidden.has(id)) hidden.delete(id); else hidden.add(id); renderCharts(); }));
    current.panels.forEach(drawPanel);
  }
  function renderHeader() {
    const price = last(P('BRENT'))?.[0] || last(P('WTI'))?.[0], stock = last(P('WCESTUS1'))?.[0];
    const age = price ? Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(price)) / DAY) : null;
    $('energy-asof').innerHTML = price ? `ราคาล่าสุด ณ ${thDate(price)}${age > 5 ? ` <span class="macro-stale">· ล่าช้า ${age} วัน</span>` : ''}${stock ? `<br>สต็อก EIA ณ ${thDate(stock)}` : ''}` : 'ยังไม่มีข้อมูล';
    const kept = (data.kept || []).length;
    $('energy-status').textContent = `ที่มา: ${(data.sources || []).join(' / ') || '—'} · ${Object.keys(data.series).filter(id => META[id]).length} ชุดข้อมูล${kept ? ` · ${kept} ชุดใช้ข้อมูลรอบก่อนหน้า` : ''} · สต็อกและการผลิตเป็นข้อมูลรายสัปดาห์`;
  }
  async function load() {
    try {
      const r = await fetch(`data/energy.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error('load');
      const json = await r.json();
      if (!json || typeof json.series !== 'object') throw new Error('invalid');
      data = json;
      try {
        const ships = await (await fetch(`data/shipping.json?t=${Date.now()}`, { cache: 'no-store' })).json();
        if (ships && typeof ships.series === 'object') {
          data = { ...json, series: { ...json.series, ...ships.series }, sources: [...(json.sources || []), ...(ships.sources || [])], kept: [...(json.kept || []), ...(ships.kept || [])] };
        }
      } catch { /* the energy page still works without ship data */ }
      $('energy-tabs').innerHTML = TABS.map(t => `<button type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}">${esc(t.label)}</button>`).join('');
      document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; document.querySelectorAll('[data-tab]').forEach(el => el.setAttribute('aria-selected', String(el === b))); renderCharts(); }));
      document.querySelectorAll('[data-period]').forEach(b => b.addEventListener('click', () => { period = b.dataset.period; document.querySelectorAll('[data-period]').forEach(el => el.setAttribute('aria-pressed', String(el === b))); renderCharts(); }));
      renderHeader(); renderPulse(); renderDrivers(); renderCharts(); renderTables(); renderShips();
      try {
        const macro = await (await fetch(`data/macro.json?t=${Date.now()}`, { cache: 'no-store' })).json();
        if (macro?.series?.DXY) { dollar = macro.series.DXY; renderDrivers(); }
      } catch { /* the dollar driver stays blank; the other drivers still score */ }
    } catch {
      $('energy-status').textContent = 'โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่';
      $('energy-asof').textContent = 'ไม่สามารถอ่านข้อมูล';
    }
  }
  document.addEventListener('themechange', () => { if (data) renderCharts(); }); // chart canvases keep the colours they were drawn with
  load();
})();
