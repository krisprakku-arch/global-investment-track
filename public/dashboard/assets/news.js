// Home page market headlines. Reads data/news.json built offline by scripts/update_news.py and
// shows only the publisher's headline with a link to it; the page works without the file.
// When the file carries a checked AI digest of those headlines, it is shown above them and labelled as AI.
(() => {
  const TAGS = {
    fed: { icon: '🏛️', label: 'เฟด / ดอกเบี้ย' },
    economy: { icon: '📈', label: 'เงินเฟ้อ / เศรษฐกิจ' },
    stocks: { icon: '🏢', label: 'งบการเงิน / ตลาดหุ้น' },
    energy: { icon: '🛢️', label: 'พลังงาน / สินค้าโภคภัณฑ์' },
  };
  const MAX = 6, MAX_POINTS = 3;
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
  // The optional Thai digest: only points with a known topic and real text, and only beside headlines.
  function digestPoints(data) {
    const points = Array.isArray(data?.digest?.points) ? data.digest.points : [];
    if (!usable(data).length) return [];
    return points.filter(p => p && TAGS[p.tag] && typeof p.text === 'string' && p.text.trim()).slice(0, MAX_POINTS);
  }
  function pointHTML(p) {
    const tag = TAGS[p.tag];
    return `<li><span class="news-tag news-${esc(p.tag)}">${tag.icon} ${tag.label}</span> ${esc(p.text.trim())}</li>`;
  }
  globalThis.NewsDesk = { ago, safeLink, usable, itemHTML, digestPoints, pointHTML };

  const box = globalThis.document?.getElementById('news');
  if (!box) return;
  fetch('data/news.json', { cache: 'no-cache' }).then(r => (r.ok ? r.json() : null)).then(data => {
    const items = usable(data);
    if (!items.length) return;
    const now = Date.now();
    document.getElementById('news-list').innerHTML = items.map(i => itemHTML(i, now)).join('');
    const sources = [...new Set(items.map(i => i.source))].join(', ');
    document.getElementById('news-sub').textContent =
      `พาดหัวต้นฉบับจาก ${sources} · กดเพื่ออ่านข่าวเต็มที่เว็บไซต์ต้นทาง${data.updated ? ` · รวบรวมล่าสุด ${ago(data.updated, now)}` : ''}`;
    const points = digestPoints(data);
    const digest = document.getElementById('news-digest');
    if (digest && points.length) {
      document.getElementById('news-digest-list').innerHTML = points.map(pointHTML).join('');
      document.getElementById('news-digest-note').textContent =
        `สรุปโดย AI (${typeof data.digest.by === 'string' && data.digest.by ? data.digest.by : 'Google Gemini'}) จากพาดหัวข่าวด้านล่างเท่านั้น · อาจคลาดเคลื่อนได้ โปรดอ่านข่าวต้นทาง`;
      digest.hidden = false;
    }
    box.hidden = false;
  }).catch(() => {});
})();
