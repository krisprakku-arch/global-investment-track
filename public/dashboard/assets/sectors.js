(function () {
  'use strict';
  const M = globalThis.MacroDesk;
  const { PERIODS, clean, last, at, windowed, change, stats, percentile, weekly } = M;
  const isNum = n => typeof n === 'number' && Number.isFinite(n);
  // A sector's yield minus the 10-year Treasury yield, in percentage points.
  const gap = (yieldPct, treasury) => isNum(yieldPct) && isNum(treasury) ? yieldPct - treasury : null;
  // Above the Treasury line = the sector pays more than the risk-free bond; below = it pays less.
  function premium(g) {
    if (!isNum(g)) return { key: 'unknown', label: 'ไม่มีข้อมูล' };
    if (g > 0) return { key: 'above', label: 'สูงกว่าพันธบัตร 10 ปี' };
    if (g < 0) return { key: 'below', label: 'ต่ำกว่าพันธบัตร 10 ปี' };
    return { key: 'equal', label: 'เท่ากับพันธบัตร 10 ปี' };
  }
  // Each day's yield minus the 10-year yield of that day (or the last one up to 10 days earlier); other days are left out.
  function gapSeries(points, treasury) {
    const bonds = clean(treasury), out = [];
    let i = -1;
    for (const [day, value] of clean(points)) {
      while (i + 1 < bonds.length && bonds[i + 1][0] <= day) i++;
      if (i >= 0 && (Date.parse(day) - Date.parse(bonds[i][0])) / 86400000 <= 10) out.push([day, +(value - bonds[i][1]).toFixed(4)]);
    }
    return out;
  }
  // Highest yield first; sectors without a value go last.
  const ranked = rows => [...rows].sort((a, b) => (isNum(b.value) ? b.value : -Infinity) - (isNum(a.value) ? a.value : -Infinity));
  globalThis.SectorDesk = { gap, premium, gapSeries, ranked };
  if (typeof document === 'undefined') return;

  const DAY = 86400000;
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const thDate = d => { const [y, m, dd] = d.split('-'); return `${Number(dd)}/${Number(m)}/${y}`; };
  const pct = v => isNum(v) ? `${v.toFixed(2)}%` : '—';
  const pp = v => isNum(v) ? `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(2)} pp` : '—';
  const SECTORS = [
    ['XLK', 'เทคโนโลยี', 'Information Technology'], ['XLC', 'บริการสื่อสาร', 'Communication Services'],
    ['XLY', 'สินค้าฟุ่มเฟือย', 'Consumer Discretionary'], ['XLP', 'สินค้าจำเป็น', 'Consumer Staples'],
    ['XLE', 'พลังงาน', 'Energy'], ['XLF', 'การเงิน', 'Financials'], ['XLV', 'สุขภาพ', 'Health Care'],
    ['XLI', 'อุตสาหกรรม', 'Industrials'], ['XLB', 'วัสดุ', 'Materials'], ['XLRE', 'อสังหาริมทรัพย์', 'Real Estate'],
    ['XLU', 'สาธารณูปโภค', 'Utilities'],
  ].map(([id, th, en]) => ({ id, th, en }));
  const BENCH = { id: 'SPY', th: 'S&P 500 ทั้งตลาด', en: 'S&P 500' };
  const NAME = Object.fromEntries([...SECTORS, BENCH].map(s => [s.id, s]));
  const MEASURES = { earn: 'Earnings Yield', div: 'Dividend Yield' };
  let data = { series: {}, earnings: {} }, treasury = [], measure = 'div', sector = 'XLK', period = '5Y', charts = [];
  const hidden = new Set();
  const D = id => clean(data.series?.[id]?.points);
  const E = id => clean(data.earnings?.[id]?.points);
  const points = (id, kind) => kind === 'earn' ? E(id) : D(id);
  const bond = () => last(treasury);
  // Compare each yield with the 10-year yield of the same day, never with a newer or much older one.
  const bondAt = day => day ? at(treasury, day, 10)?.[1] ?? null : null;
  const latest = (id, kind) => { const p = last(points(id, kind)); return { value: p?.[1] ?? null, day: p?.[0] ?? null, gap: gap(p?.[1], bondAt(p?.[0])) }; };
  const tone = g => { const k = premium(g).key; return k === 'above' || k === 'below' ? ` class="sec-${k}"` : ''; };

  function renderPulse() {
    const b = bond(), count = kind => SECTORS.filter(s => isNum(latest(s.id, kind).value));
    const above = kind => count(kind).filter(s => latest(s.id, kind).gap > 0).length;
    const line = (kind, label) => count(kind).length && b ? `<p>${label} สูงกว่าพันธบัตร ${above(kind)} จาก ${count(kind).length} Sector</p>` : `<p>${label}: ยังไม่มีข้อมูลเทียบ</p>`;
    $('sec-meter').innerHTML = `<span class="eyebrow">US 10Y Treasury Yield</span><strong>${pct(b?.[1])}</strong><p>${b ? `เส้นอ้างอิงผลตอบแทนไร้ความเสี่ยง ณ ${thDate(b[0])}` : 'ไม่มีข้อมูลพันธบัตร 10 ปี'}</p>`
      + line('earn', 'Earnings Yield') + line('div', 'Dividend Yield');
    const best = (kind, dir) => { const rows = ranked(count(kind).map(s => ({ ...s, value: latest(s.id, kind).value }))); return dir > 0 ? rows[0] : rows.at(-1); };
    const card = (title, id, kind) => {
      const v = id ? latest(id, kind) : { value: null, day: null, gap: null };
      return `<article class="macro-card"><h3>${esc(title)}</h3><strong>${pct(v.value)}</strong><small>${id ? esc(NAME[id].th) : 'ไม่มีข้อมูล'}</small><small>เทียบพันธบัตร 10 ปี <span${tone(v.gap)}>${pp(v.gap)}</span></small></article>`;
    };
    $('sec-cards').innerHTML = card('S&P 500 · Earnings Yield', isNum(latest('SPY', 'earn').value) ? 'SPY' : null, 'earn') + card('S&P 500 · Dividend Yield', isNum(latest('SPY', 'div').value) ? 'SPY' : null, 'div')
      + card('Earnings Yield สูงสุด', best('earn', 1)?.id, 'earn') + card('Earnings Yield ต่ำสุด', best('earn', -1)?.id, 'earn')
      + card('Dividend Yield สูงสุด', best('div', 1)?.id, 'div') + card('Dividend Yield ต่ำสุด', best('div', -1)?.id, 'div');
  }
  function renderRank() {
    const b = bond()?.[1], row = s => ({ ...s, ...latest(s.id, measure) });
    const rows = [...ranked(SECTORS.map(row)), { ...row(BENCH), bench: true }];
    const top = Math.max(...rows.map(r => r.value).filter(isNum), isNum(b) ? b : 0) * 1.08 || 1;
    const days = rows.map(r => r.day).filter(Boolean).sort();
    $('sec-rank-title').textContent = `${MEASURES[measure]} ราย Sector เทียบพันธบัตรสหรัฐฯ 10 ปี`;
    $('sec-rank-note').textContent = measure === 'earn'
      ? `Earnings Yield = กำไรต่อหุ้นย้อนหลัง 12 เดือน ÷ ราคา (ส่วนกลับของ P/E) · ส่วนต่างจากพันธบัตร 10 ปีคือผลตอบแทนส่วนเพิ่มของการถือหุ้นกลุ่มนั้นแทนพันธบัตร${days.length ? ` · ข้อมูล ณ ${thDate(days.at(-1))}` : ''}`
      : `Dividend Yield = เงินปันผล 4 ไตรมาสล่าสุด ÷ ราคา · บอกกระแสเงินสดที่ได้รับจริง แต่ไม่รวมกำไรที่บริษัทเก็บไว้หรือซื้อหุ้นคืน จึงมักต่ำกว่าพันธบัตรในกลุ่มเติบโตสูง${days.length ? ` · ข้อมูล ณ ${thDate(days.at(-1))}` : ''}`;
    $('sec-rank').innerHTML = rows.map(r => {
      const k = premium(r.gap).key, cls = k === 'above' || k === 'below' ? ` ${k}` : '';
      return `<li${r.bench ? ' class="sec-bench"' : ''}><span class="sec-name">${esc(r.th)}<small>${esc(r.en)} · ${esc(r.id)}</small></span>`
        + `<span class="sec-track" aria-hidden="true">${isNum(r.value) ? `<i class="sec-bar${cls}" style="width:${(r.value / top * 100).toFixed(2)}%"></i>` : ''}${isNum(b) ? `<i class="sec-mark" style="left:${(b / top * 100).toFixed(2)}%"></i>` : ''}</span>`
        + `<span class="sec-val">${pct(r.value)}<small${tone(r.gap)}>${isNum(r.value) ? pp(r.gap) : 'ไม่มีข้อมูล'}</small></span></li>`;
    }).join('');
    $('sec-rank-empty').hidden = rows.some(r => isNum(r.value));
    $('sec-rank-empty').textContent = measure === 'earn' ? 'ยังไม่มีค่า P/E ที่ยืนยันได้จากแหล่งข้อมูล ลองดู Dividend Yield' : 'ยังไม่มีข้อมูล Dividend Yield';
    $('sec-key-bond').textContent = isNum(b) ? `พันธบัตรสหรัฐฯ 10 ปี ${pct(b)}` : 'ไม่มีข้อมูลพันธบัตร 10 ปี';
    document.querySelectorAll('[data-measure]').forEach(el => el.setAttribute('aria-pressed', String(el.dataset.measure === measure)));
  }
  function panels() {
    const s = NAME[sector];
    return [
      { title: `ระดับ Yield: ${s.th} เทียบ S&P 500 และพันธบัตร 10 ปี (%)`, unit: pct, lines: [
        { key: 'div', label: `${s.th} · Dividend`, color: '--m-orange', rows: D(sector) },
        { key: 'earn', label: `${s.th} · Earnings`, color: '--m-purple', rows: E(sector) },
        { key: 'spy', label: 'S&P 500 · Dividend', color: '--m-green', rows: D('SPY') },
        { key: 'bond', label: 'พันธบัตร 10 ปี', color: '--m-blue', rows: treasury },
      ] },
      { title: `ส่วนต่าง Dividend Yield − พันธบัตร 10 ปี (จุดร้อยละ)`, unit: pp, zero: true, lines: [
        { key: 'gap', label: `${s.th}`, color: '--m-orange', rows: gapSeries(D(sector), treasury) },
        { key: 'spygap', label: 'S&P 500', color: '--m-green', rows: gapSeries(D('SPY'), treasury) },
      ] },
    ];
  }
  function drawPanel(panel, index) {
    const box = document.querySelector(`[data-panel="${index}"]`), el = box.querySelector('.macro-chart'), tip = box.querySelector('.macro-tooltip');
    const end = panel.lines.map(l => last(l.rows)?.[0]).filter(Boolean).sort().at(-1);
    const shown = panel.lines.filter(l => !hidden.has(l.key)).map(l => ({ ...l, rows: end ? (PERIODS[period] > 730 ? weekly : clean)(windowed(l.rows, PERIODS[period], end)) : [] })).filter(l => l.rows.length > 1);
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
    shown.forEach((l, i) => {
      const line = chart.addSeries(LW.LineSeries, { color: color(l.color), lineWidth: 2, priceLineVisible: false, lastValueVisible: true,
        priceFormat: { type: 'custom', minMove: 0.01, formatter: v => v.toFixed(2) } });
      line.setData(l.rows.map(r => ({ time: r[0], value: r[1] })));
      if (!i && panel.zero) line.createPriceLine({ price: 0, color: color('--text-3'), lineWidth: 1, lineStyle: LW.LineStyle.Dashed, axisLabelVisible: false, title: 'เท่ากับพันธบัตร' });
    });
    chart.timeScale().fitContent();
    const show = param => {
      const t = param.time, day = typeof t === 'string' ? t : t && typeof t === 'object' ? `${t.year}-${String(t.month).padStart(2, '0')}-${String(t.day).padStart(2, '0')}` : null;
      if (!day || !param.point || param.point.x < 0 || param.point.y < 0) { tip.hidden = true; return; }
      tip.innerHTML = `<b>${thDate(day)}</b>` + shown.map(l => `<p style="--series-color:${color(l.color)}"><span>${esc(l.label)}</span><span>${panel.unit(at(l.rows, day)?.[1])}</span></p>`).join('');
      tip.hidden = false;
      tip.style.left = Math.max(0, Math.min(el.clientWidth - tip.offsetWidth, param.point.x + 12)) + 'px';
      tip.style.top = Math.max(0, Math.min(el.clientHeight - tip.offsetHeight, param.point.y + 12)) + 'px';
    };
    chart.subscribeCrosshairMove(show);
    chart.subscribeClick(show);
  }
  function renderCharts() {
    charts.forEach(c => c.remove()); charts = [];
    const list = panels(), style = getComputedStyle(document.body);
    $('sec-panels').innerHTML = list.map((p, i) => `<div class="macro-panel" data-panel="${i}"><h3>${esc(p.title)}</h3><div class="macro-legend">`
      + p.lines.filter(l => clean(l.rows).length > 1).map(l => `<button type="button" data-toggle="${l.key}" aria-pressed="${!hidden.has(l.key)}" style="--series-color:${style.getPropertyValue(l.color).trim()}"><i></i>${esc(l.label)} ${p.unit(last(l.rows)?.[1])}</button>`).join('')
      + `</div><div class="macro-plot"><div class="macro-chart" role="img" aria-label="${esc(p.title)}"></div><div class="macro-tooltip" hidden></div><div class="macro-empty" hidden>ไม่มีข้อมูลสำหรับชุดที่เลือก</div></div></div>`).join('');
    document.querySelectorAll('[data-toggle]').forEach(b => b.addEventListener('click', () => { const k = b.dataset.toggle; if (hidden.has(k)) hidden.delete(k); else hidden.add(k); renderCharts(); }));
    list.forEach(drawPanel);
  }
  function renderTable() {
    const row = s => {
      const d = latest(s.id, 'div'), e = latest(s.id, 'earn'), pts = D(s.id), pc = percentile(pts, PERIODS['5Y']);
      return `<tr><th scope="row"><a href="chart.html?s=${encodeURIComponent(s.id)}" aria-label="ดูกราฟเทคนิคัล ${esc(s.th)} (${esc(s.id)})">${esc(s.th)}</a><small>${esc(s.en)} · ${esc(s.id)}</small></th><td>${pct(d.value)}</td><td${tone(d.gap)}>${pp(d.gap)}</td><td>${pp(change(pts, 365))}</td><td>${pct(stats(pts, PERIODS['5Y']).avg)}</td><td>${isNum(pc) ? Math.round(pc) : '—'}</td>`
        + `<td>${isNum(e.value) ? (100 / e.value).toFixed(1) : '—'}</td><td>${pct(e.value)}</td><td${tone(e.gap)}>${pp(e.gap)}</td><td>${d.day ? thDate(d.day) : '—'}</td></tr>`;
    };
    $('sec-table').innerHTML = '<thead><tr><th scope="col">Sector</th><th scope="col">Dividend Yield</th><th scope="col">เทียบ 10 ปี</th><th scope="col">เปลี่ยนแปลง 1 ปี</th><th scope="col">เฉลี่ย 5 ปี</th><th scope="col">Percentile 5 ปี</th><th scope="col">P/E</th><th scope="col">Earnings Yield</th><th scope="col">เทียบ 10 ปี</th><th scope="col">ข้อมูล ณ</th></tr></thead><tbody>'
      + [...ranked(SECTORS.map(s => ({ ...s, value: latest(s.id, 'div').value }))), BENCH].map(row).join('') + '</tbody>';
  }
  function renderHeader() {
    const ids = Object.keys(NAME).filter(id => D(id).length), newest = ids.map(id => last(D(id))[0]).sort().at(-1);
    const age = newest ? Math.round((Date.parse(new Date().toISOString().slice(0, 10)) - Date.parse(newest)) / DAY) : null;
    $('sec-asof').innerHTML = newest ? `ข้อมูลล่าสุด ณ ${thDate(newest)}${age > 5 ? ` <span class="macro-stale">· ล่าช้า ${age} วัน</span>` : ''}` : 'ยังไม่มีข้อมูล';
    const kept = (data.kept || []).length, earn = Object.keys(NAME).filter(id => E(id).length).length;
    $('sec-status').textContent = ids.length
      ? `ที่มา: ${(data.sources || []).join(' / ') || '—'} · Dividend Yield ${ids.length} ชุด · Earnings Yield ${earn} ชุด${kept ? ` · ${kept} ชุดใช้ข้อมูลรอบก่อนหน้า` : ''}${treasury.length ? '' : ' · ไม่มีข้อมูลพันธบัตร 10 ปี จึงยังเทียบส่วนต่างไม่ได้'}`
      : 'ยังไม่มีข้อมูล Yield ราย Sector ที่ยืนยันได้ ระบบจะเติมให้ในรอบอัปเดตถัดไป';
  }
  function renderAll() { renderHeader(); renderPulse(); renderRank(); renderCharts(); renderTable(); }
  const read = async name => { const r = await fetch(`data/${name}.json?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) throw new Error(name); return r.json(); };
  async function load() {
    $('sec-sector').innerHTML = SECTORS.map(s => `<option value="${s.id}">${esc(s.th)} (${esc(s.en)})</option>`).join('');
    $('sec-sector').value = sector;
    $('sec-sector').addEventListener('change', e => { sector = e.target.value; renderCharts(); });
    document.querySelectorAll('[data-measure]').forEach(b => b.addEventListener('click', () => { measure = b.dataset.measure; renderRank(); }));
    document.querySelectorAll('[data-period]').forEach(b => b.addEventListener('click', () => { period = b.dataset.period; document.querySelectorAll('[data-period]').forEach(el => el.setAttribute('aria-pressed', String(el === b))); renderCharts(); }));
    // The page works with either file missing: no sector data shows the empty state, no Treasury data hides the comparison.
    const [sectors, macro] = await Promise.allSettled([read('sectors'), read('macro')]);
    if (sectors.status === 'fulfilled' && sectors.value && typeof sectors.value.series === 'object') data = sectors.value;
    if (macro.status === 'fulfilled') treasury = clean(macro.value?.series?.DGS10?.points);
    measure = SECTORS.some(s => E(s.id).length) ? 'earn' : 'div';
    renderAll();
  }
  document.addEventListener('themechange', renderCharts); // chart canvases keep the colours they were drawn with
  load();
})();
