(function () {
  'use strict';
  const M = globalThis.MacroDesk;
  const { PERIODS, clean, last, at, windowed, change, pctChange, stats, percentile, weekly } = M;
  const isNum = n => typeof n === 'number' && Number.isFinite(n);
  // Dollar direction from the 1-month % change of the Fed broad index; moves under 0.5% count as flat.
  function dollarTrend(pct) {
    if (!isNum(pct)) return { key: 'unknown', label: 'ไม่มีข้อมูล', en: 'No data' };
    if (pct >= 0.5) return { key: 'strong', label: 'ดอลลาร์แข็งค่า', en: 'Dollar strengthening' };
    if (pct <= -0.5) return { key: 'weak', label: 'ดอลลาร์อ่อนค่า', en: 'Dollar weakening' };
    return { key: 'flat', label: 'ทรงตัว', en: 'Flat' };
  }
  // Direct US macro drivers: 1 = supports the dollar, -1 = pressures it, 0 = neutral, null = no verdict.
  // Rates use their 1-month move in percentage points; Net Liquidity uses a 1-month % change.
  function driver(id, value, move) {
    if (!isNum(value)) return null;
    if (id === 'DGS2' || id === 'DFII10') {
      if (!isNum(move)) return null;
      const m = Math.round(move * 1e6) / 1e6;
      return m >= 0.10 ? 1 : m <= -0.10 ? -1 : 0;
    }
    if (id === 'PAYEMS_CHG') return value >= 150 ? 1 : -1;
    if (id === 'NETLIQ') {
      if (!isNum(move)) return null;
      const m = Math.round(move * 1e6) / 1e6;
      return m <= -1 ? 1 : m >= 1 ? -1 : 0;
    }
    // Above 3%, inflation itself is the signal. At or below 3%, easing towards target pressures the dollar.
    if (id === 'CPI_YOY') {
      if (value > 3) return 1;
      if (value <= 2.5 || (isNum(move) && move < 0)) return -1;
      return 0;
    }
    return null;
  }
  function bias(scores) {
    const known = scores.filter(isNum);
    if (!known.length) return { key: 'unknown', label: 'ไม่มีข้อมูล', en: 'No data' };
    const sum = known.reduce((a, b) => a + b, 0);
    if (sum >= 2) return { key: 'support', label: 'ปัจจัยหนุนดอลลาร์', en: 'Drivers supportive' };
    if (sum <= -2) return { key: 'pressure', label: 'ปัจจัยกดดันดอลลาร์', en: 'Drivers under pressure' };
    return { key: 'mixed', label: 'ปัจจัยผสม', en: 'Mixed drivers' };
  }
  globalThis.FxDesk = { dollarTrend, driver, bias };
  if (typeof document === 'undefined') return;

  const DAY = 86400000;
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const signed = (v, text) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${text}`;
  const thDate = d => { const [y, m, dd] = d.split('-'); return `${Number(dd)}/${Number(m)}/${y}`; };
  const META = {
    DTWEXBGS: { th: 'ดัชนีดอลลาร์ถ่วงน้ำหนักการค้า (Broad)', short: 'Broad', color: '--m-blue' },
    DTWEXEMEGS: { th: 'ดอลลาร์เทียบตลาดเกิดใหม่ (EME)', short: 'ตลาดเกิดใหม่', color: '--m-orange' },
    DTWEXAFEGS: { th: 'ดอลลาร์เทียบประเทศพัฒนาแล้ว (AFE)', short: 'ประเทศพัฒนาแล้ว', color: '--m-green' },
    DXY: { th: 'DXY ดัชนีดอลลาร์ตลาด (6 สกุลหลัก)', short: 'DXY', color: '--m-purple' },
    SWPT: { th: 'Fed Dollar Swap Lines (ยอดคงค้าง)', short: 'Swap Lines', color: '--m-red', level: true },
    DEXTHUS: { th: 'USD/THB (บาทต่อดอลลาร์)', short: 'USD/THB', color: '--m-blue' },
    DEXUSEU: { th: 'EUR/USD (ดอลลาร์ต่อยูโร)', short: 'EUR/USD', color: '--m-green', digits: 4 },
    DEXJPUS: { th: 'USD/JPY (เยนต่อดอลลาร์)', short: 'USD/JPY', color: '--m-purple' },
    DEXUSUK: { th: 'GBP/USD (ดอลลาร์ต่อปอนด์)', short: 'GBP/USD', color: '--m-yellow', digits: 4 },
    DEXCHUS: { th: 'USD/CNY (หยวนต่อดอลลาร์)', short: 'USD/CNY', color: '--m-orange', digits: 4 },
  };
  const PAIRS = ['DEXTHUS', 'DEXUSEU', 'DEXJPUS', 'DEXUSUK', 'DEXCHUS'];
  const INDEXES = ['DTWEXBGS', 'DTWEXEMEGS', 'DTWEXAFEGS', 'DXY'];
  const TABS = [
    { id: 'pairs', label: '💱 อัตราแลกเปลี่ยน', title: 'อัตราแลกเปลี่ยนรายวัน',
      note: 'กดชื่อคู่เงินเพื่อสลับกราฟ · USD/THB, USD/JPY, USD/CNY สูงขึ้น = สกุลนั้นอ่อนค่าเทียบดอลลาร์ ส่วน EUR/USD, GBP/USD สูงขึ้น = ดอลลาร์อ่อนค่า',
      panels: [{ title: 'อัตราแลกเปลี่ยน (เลือกดูทีละคู่เงิน)', series: PAIRS, single: true }] },
    { id: 'dollar', label: '💵 ดัชนีดอลลาร์', title: 'ดัชนีดอลลาร์ของเฟด เทียบ DXY ของตลาด',
      note: 'ดัชนีของเฟดถ่วงน้ำหนักตามการค้าจริงของสหรัฐฯ (2006 = 100) ส่วน DXY เทียบ 6 สกุลหลักโดยยูโรหนักเกินครึ่ง (1973 = 100) ฐานต่างกันจึงควรเทียบทิศทาง ไม่ใช่ระดับ · สูงขึ้น = ดอลลาร์แข็ง · เส้นตลาดเกิดใหม่ที่ขึ้นเร็วกว่าเส้นประเทศพัฒนาแล้วแปลว่าแรงกดดันอยู่ที่สกุลเงินตลาดเกิดใหม่ · กดชื่อชุดข้อมูลเพื่อเปิด/ปิดเส้น',
      panels: [{ title: 'ดัชนีดอลลาร์ของเฟด 3 ชุด และ DXY', series: INDEXES }] },
    { id: 'swaps', label: '🌊 สภาพคล่องดอลลาร์', title: 'Fed Dollar Liquidity Swaps',
      note: 'ดอลลาร์ที่เฟดปล่อยให้ธนาคารกลางต่างประเทศผ่าน Swap Lines · ปกติอยู่ใกล้ศูนย์ ยอดที่พุ่งขึ้นแปลว่าตลาดโลกขาดดอลลาร์ (เช่น มี.ค. 2020) · ข้อมูลรายสัปดาห์',
      panels: [{ title: 'ยอดคงค้าง Swap Lines (พันล้านดอลลาร์)', series: ['SWPT'] }] },
  ];
  const CARDS = ['DXY', 'DTWEXEMEGS', 'DEXTHUS', 'DEXUSEU', 'DEXJPUS', 'SWPT'];
  const DRIVERS = [
    { id: 'DGS2', name: 'ทิศทางดอกเบี้ยเฟด', indicator: 'พันธบัตรสหรัฐฯ 2 ปี', kind: 'rate', why: 'พันธบัตร 2 ปีสะท้อนคาดการณ์ดอกเบี้ยเฟด ผลตอบแทนที่สูงขึ้นดึงดูดเงินฝากและการลงทุนเข้าดอลลาร์' },
    { id: 'DFII10', name: 'ดอกเบี้ยแท้จริง', indicator: 'พันธบัตร TIPS 10 ปี', kind: 'rate', why: 'ผลตอบแทนหลังหักเงินเฟ้อที่สูงขึ้นเพิ่มแรงจูงใจในการถือสินทรัพย์ดอลลาร์' },
    { id: 'PAYEMS_CHG', name: 'การจ้างงานสหรัฐฯ', indicator: 'Nonfarm Payrolls รายเดือน', kind: 'jobs', why: 'ตลาดแรงงานที่แข็งแกร่งทำให้เฟดไม่จำเป็นต้องรีบลดดอกเบี้ย จึงหนุนดอลลาร์' },
    { id: 'NETLIQ', name: 'สภาพคล่องดอลลาร์', indicator: 'Fed Net Liquidity', kind: 'bn', why: 'สภาพคล่องที่หดตัวทำให้ดอลลาร์ในระบบตึงตัว ส่วนสภาพคล่องที่ขยายตัวมักกดดันดอลลาร์' },
    { id: 'CPI_YOY', name: 'แรงกดดันเงินเฟ้อ', indicator: 'CPI รายปี', kind: 'rate', why: 'เงินเฟ้อที่ยังสูงบีบให้เฟดคงดอกเบี้ยสูงนานขึ้น ขณะที่เงินเฟ้อชะลอสู่เป้าหมายเปิดทางให้ผ่อนคลายนโยบาย' },
  ];
  const EFFECT = { 1: { key: 'support', label: 'หนุน' }, '-1': { key: 'pressure', label: 'กดดัน' }, 0: { key: 'neutral', label: 'เป็นกลาง' } };
  let data = { series: {} }, tab = 'pairs', period = '3Y', charts = [];
  const hidden = new Set(PAIRS.slice(1));
  const S = id => data.series[id] || {};
  const P = id => clean(S(id).points);
  function fmt(id, v) {
    if (!isNum(v)) return '—';
    if (S(id).unit === 'USD bn') return `$${v.toFixed(2)} bn`;
    const digits = META[id].digits ?? 2;
    return v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }
  // Swap lines sit near zero, so a % change is meaningless there; show the change in dollars instead.
  function delta(id, days) {
    if (META[id].level) { const v = change(P(id), days); return isNum(v) ? signed(v, `$${Math.abs(v).toFixed(2)} bn`) : '—'; }
    const v = pctChange(P(id), days);
    return isNum(v) ? signed(v, `${Math.abs(v).toFixed(2)}%`) : '—';
  }
  function renderPulse() {
    const pts = P('DTWEXBGS'), now = last(pts), month = pctChange(pts, 30), year = pctChange(pts, 365), trend = dollarTrend(month), pct5 = percentile(pts, PERIODS['5Y']);
    $('fx-meter').className = `macro-meter fx-${trend.key}`;
    $('fx-meter').innerHTML = `<span class="eyebrow">Fed Broad Dollar Index</span><strong>${esc(trend.label)}</strong>`
      + `<p>${esc(trend.en)} · ดัชนี ${fmt('DTWEXBGS', now?.[1])}${now ? ` ณ ${thDate(now[0])}` : ''}</p>`
      + `<p>1 เดือน ${delta('DTWEXBGS', 30)} · 1 ปี ${isNum(year) ? delta('DTWEXBGS', 365) : '—'}</p>`
      + `<p>${isNum(pct5) ? `สูงกว่า ${Math.round(pct5)}% ของช่วง 5 ปีล่าสุด` : 'ยังคำนวณเทียบ 5 ปีไม่ได้'}</p>`;
    $('fx-cards').innerHTML = CARDS.map(id => {
      const now = last(P(id));
      return `<article class="macro-card"><h3>${esc(META[id].th)}</h3><strong>${fmt(id, now?.[1])}</strong><small>1 เดือน ${delta(id, 30)}</small><small>${now ? `ณ ${thDate(now[0])}` : 'ไม่มีข้อมูล'}</small></article>`;
    }).join('');
  }
  function driverValue(d, v) {
    if (!isNum(v)) return '—';
    if (d.kind === 'rate') return `${v.toFixed(2)}%`;
    if (d.kind === 'jobs') return signed(v, `${Math.abs(Math.round(v)).toLocaleString('en-US')}K`);
    if (d.kind === 'bn') return Math.abs(v) >= 1000 ? `$${(v / 1000).toFixed(2)} tn` : `$${v.toFixed(1)} bn`;
    return v.toFixed(2);
  }
  function driverMove(d) {
    if (d.id === 'PAYEMS_CHG') return { v: null, text: 'ใช้ยอดเดือนล่าสุด' };
    const v = d.id === 'NETLIQ' ? pctChange(P(d.id), 30) : change(P(d.id), 30);
    if (!isNum(v)) return { v, text: '—' };
    if (d.id === 'NETLIQ') return { v, text: signed(v, `${Math.abs(v).toFixed(2)}%`) };
    if (d.id === 'CPI_YOY') return { v, text: signed(v, `${Math.abs(v).toFixed(2)} pp`) };
    return { v, text: signed(v, `${Math.abs(Math.round(v * 100))} bps`) };
  }
  function renderDrivers() {
    const rows = DRIVERS.map(d => {
      const now = last(P(d.id)), move = driverMove(d);
      return { d, now, move, score: driver(d.id, now?.[1], move.v) };
    });
    const scores = rows.map(r => r.score), view = bias(scores), known = scores.filter(isNum).length;
    const dxy = last(P('DXY'));
    $('fx-driver-meter').className = `macro-meter fx-${view.key}`;
    $('fx-driver-meter').innerHTML = '<span class="eyebrow">Dollar Drivers · 1 เดือน</span>'
      + `<strong>${esc(view.label)}</strong><p>${esc(view.en)} · หนุน ${scores.filter(s => s === 1).length} · กดดัน ${scores.filter(s => s === -1).length} · เป็นกลาง ${scores.filter(s => s === 0).length} จาก ${known} ปัจจัย</p>`
      + `<p>DXY ${fmt('DXY', dxy?.[1])}${dxy ? ` ณ ${thDate(dxy[0])}` : ''} · 1 เดือน ${delta('DXY', 30)}</p>`;
    $('fx-drivers').innerHTML = '<thead><tr><th scope="col">ปัจจัย</th><th scope="col">ล่าสุด</th><th scope="col">เปลี่ยนแปลง 1 เดือน</th><th scope="col">ผลต่อดอลลาร์</th><th scope="col">เหตุผล</th></tr></thead><tbody>'
      + rows.map(({ d, now, move, score }) => {
        const effect = EFFECT[score];
        return `<tr><th scope="row">${esc(d.name)}<small>${esc(d.indicator)}${now ? ` · ณ ${thDate(now[0])}` : ' · ไม่มีข้อมูล'}</small></th><td>${driverValue(d, now?.[1])}</td><td>${move.text}</td>`
          + `<td>${effect ? `<span class="macro-badge fx-${effect.key}">${effect.label}</span>` : '—'}</td><td>${esc(d.why)}</td></tr>`;
      }).join('') + '</tbody>';
  }
  function renderTable() {
    $('fx-table').innerHTML = '<thead><tr><th scope="col">ดัชนี / คู่เงิน</th><th scope="col">ล่าสุด</th><th scope="col">1 วัน</th><th scope="col">1 สัปดาห์</th><th scope="col">1 เดือน</th><th scope="col">1 ปี</th><th scope="col">ต่ำสุด 52 สัปดาห์</th><th scope="col">สูงสุด 52 สัปดาห์</th><th scope="col">ที่มา</th></tr></thead><tbody>'
      + [...INDEXES, ...PAIRS, 'SWPT'].map(id => {
        const now = last(P(id)), st = stats(P(id), 365);
        return `<tr><th scope="row">${esc(META[id].th)}<small>${now ? `ณ ${thDate(now[0])}` : ''}</small></th><td>${fmt(id, now?.[1])}</td><td>${S(id).freq === 'W' ? '—' : delta(id, 1)}</td><td>${delta(id, 7)}</td><td>${delta(id, 30)}</td><td>${delta(id, 365)}</td><td>${fmt(id, st.low)}</td><td>${fmt(id, st.high)}</td><td>${esc(S(id).source || '—')}</td></tr>`;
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
      rightPriceScale: { borderColor: color('--border') },
      crosshair: { mode: LW.CrosshairMode.Normal },
      handleScroll: { mouseWheel: false, pressedMouseMove: true, horzTouchDrag: true, vertTouchDrag: false }, handleScale: { mouseWheel: false, pinch: true },
    });
    charts.push(chart);
    shown.forEach(s => {
      const line = chart.addSeries(LW.LineSeries, { color: color(META[s.id].color), lineWidth: 2, priceLineVisible: false, lastValueVisible: true,
        priceFormat: { type: 'custom', minMove: 0.0001, formatter: v => fmt(s.id, v).replace(' bn', '') } });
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
    $('fx-tab-title').textContent = current.title;
    $('fx-tab-note').textContent = current.note;
    $('fx-panels').innerHTML = current.panels.map((p, i) => `<div class="macro-panel" data-panel="${i}"><h3>${esc(p.title)}</h3><div class="macro-legend">`
      + p.series.map(id => `<button type="button" data-toggle="${id}" data-in="${i}" aria-pressed="${!hidden.has(id)}" style="--series-color:${style.getPropertyValue(META[id].color).trim()}"><i></i>${esc(META[id].short)} ${fmt(id, last(P(id))?.[1])}</button>`).join('')
      + `</div><div class="macro-plot"><div class="macro-chart"></div><div class="macro-tooltip" hidden></div><div class="macro-empty" hidden>ไม่มีข้อมูลสำหรับชุดที่เลือก</div></div></div>`).join('');
    document.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => {
      const id = b.dataset.toggle, panel = current.panels[b.dataset.in];
      if (panel.single) { panel.series.forEach(s => hidden.add(s)); hidden.delete(id); } else if (hidden.has(id)) hidden.delete(id); else hidden.add(id);
      renderCharts();
    }));
    current.panels.forEach(drawPanel);
  }
  function renderHeader() {
    const ids = Object.keys(META).filter(id => P(id).length), newest = ids.map(id => last(P(id))[0]).sort().at(-1);
    const age = newest ? Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(newest)) / DAY) : null;
    $('fx-asof').innerHTML = newest ? `ข้อมูลล่าสุด ณ ${thDate(newest)}${age > 5 ? ` <span class="macro-stale">· ล่าช้า ${age} วัน</span>` : ''}` : 'ยังไม่มีข้อมูล';
    const sources = [...new Set(ids.map(id => S(id).source).filter(Boolean))];
    $('fx-status').textContent = `ที่มา: ${sources.join(' / ') || '—'} · ${ids.length} ชุดข้อมูล · ดัชนีดอลลาร์ของเฟดออกช้ากว่าราคาตลาดราว 1 สัปดาห์ ส่วน DXY เป็นราคาตลาด`;
  }
  async function load() {
    try {
      const r = await fetch(`data/macro.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error('load');
      const json = await r.json();
      if (!json || typeof json.series !== 'object') throw new Error('invalid');
      data = json;
      $('fx-tabs').innerHTML = TABS.map(t => `<button type="button" role="tab" data-tab="${t.id}" aria-selected="${t.id === tab}">${esc(t.label)}</button>`).join('');
      document.querySelectorAll('[data-tab]').forEach(b => b.addEventListener('click', () => { tab = b.dataset.tab; document.querySelectorAll('[data-tab]').forEach(el => el.setAttribute('aria-selected', String(el === b))); renderCharts(); }));
      document.querySelectorAll('[data-period]').forEach(b => b.addEventListener('click', () => { period = b.dataset.period; document.querySelectorAll('[data-period]').forEach(el => el.setAttribute('aria-pressed', String(el === b))); renderCharts(); }));
      renderHeader(); renderPulse(); renderDrivers(); renderCharts(); renderTable();
    } catch {
      $('fx-status').textContent = 'โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่';
      $('fx-asof').textContent = 'ไม่สามารถอ่านข้อมูล';
    }
  }
  document.addEventListener('themechange', () => { if (data) renderCharts(); }); // chart canvases keep the colours they were drawn with
  load();
})();
