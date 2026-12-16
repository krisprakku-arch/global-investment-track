// Day/night theme for every dashboard page. Loaded in <head> so the colours are set before first paint.
// A choice made with the button wins and is remembered; without one the page follows the device clock.
(() => {
  const KEY = 'dash-theme', DAY_START = 6, DAY_END = 18;
  const pick = (stored, hour) => stored === 'light' || stored === 'dark' ? stored : hour >= DAY_START && hour < DAY_END ? 'light' : 'dark';
  globalThis.DashTheme = { pick };
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const stored = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
  let button = null;
  function label() {
    if (!button) return;
    const dark = root.dataset.theme === 'dark';
    button.textContent = dark ? '☀️' : '🌙';
    button.setAttribute('aria-label', dark ? 'สลับเป็นโหมดกลางวัน' : 'สลับเป็นโหมดกลางคืน');
    button.title = button.getAttribute('aria-label');
  }
  function apply(theme) {
    if (root.dataset.theme === theme) return;
    const first = !root.dataset.theme;
    root.dataset.theme = theme;
    label();
    if (!first) document.dispatchEvent(new Event('themechange')); // pages redraw canvas charts on this
  }
  const auto = () => apply(pick(stored(), new Date().getHours()));
  auto();
  setInterval(auto, 60000); // crosses 06:00 / 18:00 while the page stays open
  document.addEventListener('DOMContentLoaded', () => {
    const nav = document.querySelector('.secnav-inner');
    if (!nav) return;
    button = document.createElement('button');
    button.type = 'button'; button.className = 'theme-toggle';
    button.addEventListener('click', () => {
      const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, next); } catch { /* private mode: the choice lasts for this page only */ }
      apply(next);
    });
    nav.appendChild(button);
    label();
  });
})();
