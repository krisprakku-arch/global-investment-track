// Home page market headlines. Reads data/news.json built offline by scripts/update_news.py and
// shows only the publisher's headline with a link to it; the page works without the file.
// When the file carries the checked twice-daily market wrap (08:00 and 17:00 Bangkok time), it is shown above
// the headlines: every figure in it was written by the updater, the reasons by the AI.
(() => {
  const TAGS = {
    fed: { icon: '🏛️', label: 'เฟด / ดอกเบี้ย' },
    economy: { icon: '📈', label: 'เงินเฟ้อ / เศรษฐกิจ' },
    stocks: { icon: '🏢', label: 'งบการเงิน / ตลาดหุ้น' },
    energy: { icon: '🛢️', label: 'พลังงาน / สินค้าโภคภัณฑ์' },
    asia: { icon: '🌏', label: 'เอเชีย' },
  };
  const MAX = 6, MAX_POINTS = 9;
  const ROUNDS = { morning: 'รอบเช้า 08:00 น.', evening: 'รอบเย็น 17:00 น.' };
  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // "2 ชม. ที่แล้ว": whole units, rounded down, never a future time.
  function ago(iso, now) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return '';
    const min = Math.floor((now - t) / 60000);
    if (min < 1) return 'เมื่อสักครู่';
    if (min < 60) return `${min} นาทีที่แล้ว`;
    if (min < 1440) return `${Math.floor(min / 60)} ชม. ที่แล้ว`;
    return `${Math.floor(min / 1440)} วันที่แล้ว`;
  }
  function safeLink(url) {
    try { const u = new URL(url); return u.protocol === 'https:' ? u.href : null; } catch { return null; }
  }
  // Only complete entries are shown: a headline, an https link, an outlet and a readable time.
  function usable(data) {
    const items = Array.isArray(data?.items) ? data.items : [];
    return items.filter(i => i && typeof i.title === 'string' && i.title.trim() && safeLink(i.link)
      && typeof i.source === 'string' && i.source && Number.isFinite(Date.parse(i.published))).slice(0, MAX);
  }
  function itemHTML(i, now) {
    const tag = TAGS[i.tag];
    return `<li class="news-item">${tag ? `<span class="news-tag news-${esc(i.tag)}">${tag.icon} ${tag.label}</span>` : ''}
      <a href="${esc(safeLink(i.link))}" target="_blank" rel="noopener noreferrer">${esc(i.title.trim())}</a>
      <span class="news-meta">${esc(i.source)} · <time datetime="${esc(i.published)}">${ago(i.published, now)}</time></span></li>`;
  }
  const words = v => (typeof v === 'string' && v.trim() ? v.trim() : null);
  // "23 ธ.ค." from the briefing's own Bangkok date; anything else shows no date rather than a wrong one.
  function thaiDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m && MONTHS[m[2] - 1] && m[3] >= 1 && m[3] <= 31 ? `${Number(m[3])} ${MONTHS[m[2] - 1]}` : '';
  }
  const WRAPS = { morning: 'สรุปตลาดเช้า', evening: 'สรุปตลาดบ่าย' };
  const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
  const FULL_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
  const ICONS = { overview: '📈', indices: '📊', gold: '🥇', oil: '🛢️', baht: '💵', bonds: '🏦', watch: '📋' };
  // "วันศุกร์ที่ 25 ธันวาคม 2569" (Buddhist year) from the briefing's own Bangkok date, or nothing.
  function fullThaiDate(iso) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    const t = m ? Date.UTC(m[1], m[2] - 1, m[3]) : NaN;
    if (!Number.isFinite(t) || new Date(t).getUTCDate() !== Number(m[3])) return '';
    return `วัน${DAYS[new Date(t).getUTCDay()]}ที่ ${Number(m[3])} ${FULL_MONTHS[m[2] - 1]} ${Number(m[1]) + 543}`;
  }
  const part = s => (words(s?.title) && words(s?.text) ? { title: words(s.title), text: words(s.text) } : null);
  // The market wrap: an overview, index rows with their figures, asset blocks, an outlook and what to watch.
  function wrap(d) {
    const overview = part(d.overview), outlook = part(d.outlook), watch = part(d.watch);
    const rows = (Array.isArray(d.indices?.rows) ? d.indices.rows : [])
      .filter(r => words(r?.name) && words(r?.level) && words(r?.change))
      .map(r => ({ name: r.name.trim(), level: r.level.trim(), change: r.change.trim(), closed: r.closed === true,
        text: words(r.text), range: words(r.range?.high) && words(r.range?.low) ? { high: r.range.high.trim(), low: r.range.low.trim() } : null }));
    if (!overview || !outlook || !watch || !rows.length) return null;
    const blocks = (Array.isArray(d.blocks) ? d.blocks : []).map(b => ({ key: words(b?.key), title: words(b?.title), text: words(b?.text),
      lines: (Array.isArray(b?.lines) ? b.lines : []).map(words).filter(Boolean) })).filter(b => b.title && b.lines.length);
    const sources = (Array.isArray(d.sources) ? d.sources : []).filter(s => words(s?.source) && safeLink(s?.link)).slice(0, 10);
    const date = fullThaiDate(d.date);
    return { wrap: true, session: d.session, title: `${WRAPS[d.session]}${date ? ` · ${date}` : ''}`, overview, outlook, watch, rows, blocks, sources,
      indicesTitle: words(d.indices.title) || 'รายดัชนี' };
  }
  function briefing(data) {
    const d = data?.digest;
    if (!d || !ROUNDS[d.session]) return null;
    const made = Date.parse(d.generated);
    const generated = Number.isFinite(made) ? new Intl.DateTimeFormat('th-TH', {
      timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).format(made) : '';
    const b = d.indices ? wrap(d) : points(d);
    return b && { ...b, generated };
  }
  // The earlier briefing shape (two sections and a list of points), still shown until the next round replaces it.
  // Independent briefing: a known round, both market sections and at least one point, even during an RSS outage.
  function points(d) {
    const sections = (Array.isArray(d.sections) ? d.sections : [])
      .map(s => ({ title: words(s?.title), text: words(s?.text) })).filter(s => s.title && s.text).slice(0, 2);
    const points = (Array.isArray(d.points) ? d.points : []).map(words).filter(Boolean).slice(0, MAX_POINTS);
    if (sections.length < 2 || !points.length) return null;
    const date = thaiDate(d.date);
    const pointSources = points.map((_, i) => (Array.isArray(d.pointSources?.[i]) ? d.pointSources[i] : [])
      .filter(s => words(s?.source) && safeLink(s?.link)).slice(0, 3));
    return { title: `สรุปภาวะตลาด · ${ROUNDS[d.session]}${date ? ` · ${date}` : ''}`, sections, points, pointSources,
      pointsTitle: words(d.pointsTitle) || 'ปัจจัยสำคัญ', by: words(d.by) || 'AI' };
  }
  // Text only, with signed changes coloured so a rise and a fall can be told apart at a glance.
  const prose = text => esc(text).replace(/(^|[\s(])([+-])(\d[\d,]*(?:\.\d+)?\s?(?:%|bp))/g,
    (_, lead, sign, rest) => `${lead}<span class="${sign === '+' ? 'news-up' : 'news-down'}">${sign}${rest}</span>`);
  const head = (icon, title) => `<h4><span aria-hidden="true">${icon}</span> ${esc(title)}</h4>`;
  function rowHTML(r) {
    const dir = r.change.startsWith('+') ? ['🔺', 'news-up'] : r.change.startsWith('-') ? ['🔻', 'news-down'] : ['➡️', 'news-flat'];
    const range = r.range ? ` (สูงสุด ${esc(r.range.high)} ต่ำสุด ${esc(r.range.low)} จุด)` : '';
    return `<li class="news-row"><p class="news-row-head"><span aria-hidden="true">${dir[0]}</span> <strong>${esc(r.name)}</strong> ${r.closed ? 'ปิดที่' : 'ล่าสุด'} ${esc(r.level)} จุด <span class="${dir[1]}">${esc(r.change)}</span></p>${
      r.text || range ? `<p class="news-row-text">${r.text ? prose(r.text) : ''}${range}</p>` : ''}</li>`;
  }
  // Sources grouped by outlet, each story a numbered link, so nine stories from two outlets stay one short line.
  function sourcesHTML(sources) {
    const by = new Map();
    for (const s of sources) by.set(s.source.trim(), [...(by.get(s.source.trim()) || []), safeLink(s.link)]);
    return [...by].map(([name, links]) => (links.length === 1
      ? `<a href="${esc(links[0])}" target="_blank" rel="noopener noreferrer">${esc(name)}</a>`
      : `${esc(name)} ${links.map((l, i) => `<a href="${esc(l)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(name)} ${i + 1}">[${i + 1}]</a>`).join(' ')}`)).join(' · ');
  }
  function wrapHTML(b) {
    return head(ICONS.overview, b.overview.title) + `<p>${prose(b.overview.text)}</p>`
      + head(ICONS.indices, b.indicesTitle) + `<ul class="news-rows">${b.rows.map(rowHTML).join('')}</ul>`
      + b.blocks.map(k => head(ICONS[k.key] || '•', k.title) + k.lines.map(l => `<p class="news-fig">${prose(l)}</p>`).join('')
        + (k.text ? `<p>${prose(k.text)}</p>` : '')).join('')
      + head(b.session === 'morning' ? '🌅' : '🌙', b.outlook.title) + `<p>${prose(b.outlook.text)}</p>`
      + head(ICONS.watch, b.watch.title) + `<p>${prose(b.watch.text)}</p>`
      + `<p class="news-sources">ตัวเลขราคาจากข้อมูลตลาดของเว็บนี้${b.sources.length ? ` · แหล่งอ้างอิงข่าว: ${sourcesHTML(b.sources)}` : ''}</p>`;
  }
  function briefingHTML(b) {
    if (b.wrap) return wrapHTML(b);
    return b.sections.map(s => `<h4>${esc(s.title)}</h4><p>${prose(s.text)}</p>`).join('')
      + `<h4>${esc(b.pointsTitle)}</h4><ul>${b.points.map((p, i) => `<li>${prose(p)}${b.pointSources[i].length
        ? `<span class="news-evidence">${b.pointSources[i].map(s => `<a href="${esc(safeLink(s.link))}" target="_blank" rel="noopener noreferrer">${esc(s.source)}</a>`).join(' · ')}</span>` : ''}</li>`).join('')}</ul>`;
  }
  globalThis.NewsDesk = { ago, safeLink, usable, itemHTML, thaiDate, fullThaiDate, briefing, briefingHTML };

  const box = globalThis.document?.getElementById('news');
  if (!box) return;
  fetch('data/news.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).then(data => {
    const items = usable(data);
    const brief = briefing(data);
    if (!items.length && !brief) return;
    const now = Date.now();
    document.getElementById('news-list').innerHTML = items.map(i => itemHTML(i, now)).join('');
    const sources = [...new Set(items.map(i => i.source))].join(', ');
    document.getElementById('news-sub').textContent =
      items.length ? `พาดหัวต้นฉบับจาก ${sources} · กดเพื่ออ่านข่าวเต็มที่เว็บไซต์ต้นทาง${data.updated ? ` · รวบรวมล่าสุด ${ago(data.updated, now)}` : ''}`
        : 'พาดหัวข่าวไม่พร้อมใช้งาน · อ่านแหล่งอ้างอิงใต้ปัจจัยสำคัญ';
    const digest = document.getElementById('news-digest');
    if (digest && brief) {
      document.getElementById('news-digest-title').textContent = brief.title;
      document.getElementById('news-digest-body').innerHTML = briefingHTML(brief);
      document.getElementById('news-digest-note').textContent =
        `${brief.generated ? `สรุปล่าสุด ${brief.generated} น. · ` : ''}ข้อมูลอาจคลาดเคลื่อน ไม่ใช่คำแนะนำการลงทุน`;
      digest.hidden = false;
    }
    box.hidden = false;
  }).catch(() => {});
})();
