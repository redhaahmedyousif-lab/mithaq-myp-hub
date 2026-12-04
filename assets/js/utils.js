/* ==========================================================================
   ميثاق MYP — أدوات مشتركة (Utilities)
   يُستخدم في الواجهة الطلابية ولوحة التحكم معاً.
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------ DOM ------------------------------ */
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  /** تهريب النصوص قبل حقنها في HTML */
  const esc = (v) => String(v ?? '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  const uid = (prefix = 'id') => prefix + '_' + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-4);
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
  const pad = (n) => String(n).padStart(2, '0');

  /* ------------------------------ Icons ------------------------------ */
  // مجموعة أيقونات خطية خفيفة (24×24) بأسلوب Lucide
  const ICONS = {
    home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M9.5 21v-6h5v6"/>',
    calendar: '<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    folder: '<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H10l2 2.5h6.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>',
    file: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
    moon: '<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a7 7 0 0 0 11 11z"/>',
    bell: '<path d="M6 8a6 6 0 1 1 12 0c0 7 3 8.5 3 8.5H3S6 15 6 8"/><path d="M10 20a2 2 0 0 0 4 0"/>',
    alert: '<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17.5v.01"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M4 20h4L19 9a2.8 2.8 0 0 0-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
    upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
    eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    chevL: '<path d="m15 18-6-6 6-6"/>',
    chevR: '<path d="m9 18 6-6-6-6"/>',
    chevD: '<path d="m6 9 6 6 6-6"/>',
    menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
    settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    lock: '<rect x="4" y="10.5" width="16" height="10.5" rx="2.5"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
    sparkles: '<path d="M12 3l1.8 4.7 4.7 1.8-4.7 1.8L12 16l-1.8-4.7-4.7-1.8 4.7-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M17 5h3v2a3 3 0 0 1-3 3M7 5H4v2a3 3 0 0 0 3 3"/>',
    zap: '<path d="M13 2 4 14h7l-1 8 9-12h-7z"/>',
    book: '<path d="M4 19.5V5a2.5 2.5 0 0 1 2.5-2.5H20v17H6.5A2.5 2.5 0 0 0 4 22a2.5 2.5 0 0 1 2.5-2.5H20"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/>',
    pin: '<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
    grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/>',
    copy: '<rect x="8" y="8" width="13" height="13" rx="2.5"/><path d="M16 8V5.5A2.5 2.5 0 0 0 13.5 3h-8A2.5 2.5 0 0 0 3 5.5v8A2.5 2.5 0 0 0 5.5 16H8"/>',
    refresh: '<path d="M21 12a9 9 0 0 1-15.5 6.2L3 16M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M3 21v-5h5"/>',
    flame: '<path d="M12 22c4 0 7-2.8 7-7 0-4.5-4-7-4-11-3 2-5 4.5-5 7.5C8.5 10 8 9 8 7.5 6 9 5 11.5 5 15c0 4.2 3 7 7 7z"/>',
    target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
    compass: '<circle cx="12" cy="12" r="9"/><path d="m15.5 8.5-2 5-5 2 2-5z"/>',
    calc: '<rect x="5" y="2.5" width="14" height="19" rx="2.5"/><path d="M8.5 6.5h7M8.5 11h.01M12 11h.01M15.5 11h.01M8.5 14.5h.01M12 14.5h.01M15.5 14.5v3.5M8.5 18h.01M12 18h.01"/>',
    bulb: '<path d="M9 18h6M10 21.5h4M12 2.5a6.5 6.5 0 0 0-4 11.6c.7.6 1 1.4 1 2.4h6c0-1 .3-1.8 1-2.4A6.5 6.5 0 0 0 12 2.5z"/>',
    lifebuoy: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="m5.6 5.6 3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6"/>',
    idcard: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><circle cx="8.5" cy="11" r="2.2"/><path d="M5.5 16a3 3 0 0 1 6 0M14 10h5M14 13.5h3.5"/>',
    link: '<path d="M10 14a4.5 4.5 0 0 0 6.4 0l3-3a4.5 4.5 0 0 0-6.4-6.4l-1 1M14 10a4.5 4.5 0 0 0-6.4 0l-3 3a4.5 4.5 0 0 0 6.4 6.4l1-1"/>',
    external: '<path d="M14 4h6v6M20 4l-9 9M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
    printer: '<path d="M6 9V3h12v6M6 18H4.5A1.5 1.5 0 0 1 3 16.5v-6A1.5 1.5 0 0 1 4.5 9h15a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5H18M6 14h12v7H6z"/>',
    filter: '<path d="M3 5h18l-7 8.5V20l-4-2v-4.5z"/>',
    activity: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
    database: '<ellipse cx="12" cy="5.5" rx="8" ry="3"/><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
    image: '<rect x="3" y="3" width="18" height="18" rx="2.5"/><circle cx="9" cy="9" r="2"/><path d="m21 15-5-5L5 21"/>',
    medal: '<circle cx="12" cy="9" r="6"/><path d="M8.5 14 7 21.5l5-2.5 5 2.5-1.5-7.5"/>',
    coffee: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5zM17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 2.5v3M12 2.5v3"/>',
    layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>',
    shield: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6z"/>',
    flip: '<path d="M4 7h13l-3-3M20 17H7l3 3"/>',
    star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    dots: '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>',
    volume: '<path d="M4 9.5h4L13 5v14l-5-4.5H4z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>'
  };
  const icon = (name, cls = '') =>
    `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;

  /* ------------------------------ Dates ------------------------------ */
  // نعتمد التوقيت المحلي للجهاز (البحرين UTC+3). التاريخ بصيغة YYYY-MM-DD.
  const LOCALE = 'ar-BH-u-nu-latn';
  const DAY_NAMES = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const SCHOOL_DAYS = [0, 1, 2, 3, 4]; // الأحد → الخميس

  /** تحويل 'YYYY-MM-DD' إلى Date محلي (بداية اليوم أو نهايته) */
  function parseDate(str, endOfDay = false) {
    if (!str) return null;
    if (str instanceof Date) return new Date(str);
    const [datePart, timePart] = String(str).split('T');
    const [y, m, d] = datePart.split('-').map(Number);
    if (timePart) {
      const [hh, mm] = timePart.split(':').map(Number);
      return new Date(y, m - 1, d, hh || 0, mm || 0, 0);
    }
    return endOfDay ? new Date(y, m - 1, d, 23, 59, 59, 999) : new Date(y, m - 1, d, 0, 0, 0, 0);
  }
  const toISODate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const sameDay = (a, b) => a && b && a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  const daysBetween = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 86400000);

  /** بداية الأسبوع الدراسي (الأحد) للتاريخ المعطى */
  function weekStart(d) { const s = startOfDay(d); return addDays(s, -s.getDay()); }

  function fmtDate(d, opts = { weekday: 'long', day: 'numeric', month: 'long' }) {
    if (typeof d === 'string') d = parseDate(d);
    if (!d || isNaN(d)) return '';
    return new Intl.DateTimeFormat(LOCALE, opts).format(d);
  }
  const fmtShort = (d) => fmtDate(d, { day: 'numeric', month: 'short' });
  const fmtFull = (d) => fmtDate(d, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  function fmtRange(start, end) {
    if (!end || start === end) return fmtDate(start, { day: 'numeric', month: 'long', year: 'numeric' });
    const s = parseDate(start), e = parseDate(end);
    if (s.getMonth() === e.getMonth() && s.getFullYear() === e.getFullYear())
      return `${s.getDate()} – ${fmtDate(e, { day: 'numeric', month: 'long', year: 'numeric' })}`;
    return `${fmtDate(s, { day: 'numeric', month: 'long' })} – ${fmtDate(e, { day: 'numeric', month: 'long', year: 'numeric' })}`;
  }

  /** "بعد 3 أيام" / "اليوم" / "غداً" / "منذ يومين" */
  function relDay(date, now = new Date()) {
    const n = daysBetween(now, typeof date === 'string' ? parseDate(date) : date);
    if (n === 0) return 'اليوم';
    if (n === 1) return 'غداً';
    if (n === -1) return 'أمس';
    if (n === 2) return 'بعد يومين';
    if (n > 2 && n <= 10) return `بعد ${n} أيام`;
    if (n > 10) return `بعد ${n} يوماً`;
    if (n === -2) return 'منذ يومين';
    return n < -10 ? `منذ ${-n} يوماً` : `منذ ${-n} أيام`;
  }

  /** "HH:MM" → دقائق منذ منتصف الليل */
  const toMin = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + (m || 0); };
  /** تنسيق وقت 24 ساعة إلى 12 ساعة عربي */
  function fmtTime(hhmm) {
    let [h, m] = String(hhmm).split(':').map(Number);
    const suffix = h >= 12 ? 'م' : 'ص';
    h = h % 12 || 12;
    return `${h}:${pad(m || 0)} ${suffix}`;
  }

  /* ------------------------------ Theme ------------------------------ */
  const THEME_KEY = 'mithaq-myp:theme';
  function initTheme() {
    const saved = localStorage.getItem(THEME_KEY);
    const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(saved || (prefersDark ? 'dark' : 'light'));
  }
  function applyTheme(t) {
    document.documentElement.dataset.theme = t;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = t === 'dark' ? '#0b0f1f' : '#f4f6fb';
    $$('[data-theme-icon]').forEach((el) => { el.innerHTML = icon(t === 'dark' ? 'sun' : 'moon'); });
  }
  function toggleTheme() {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    // انتقال ناعم بين الوضعين
    document.documentElement.classList.add('theme-anim');
    applyTheme(next);
    localStorage.setItem(THEME_KEY, next);
    setTimeout(() => document.documentElement.classList.remove('theme-anim'), 450);
  }

  /* ------------------------------ Toast ------------------------------ */
  function toast(msg, type = 'ok', ms = 2600) {
    let host = $('#toasts');
    if (!host) { host = document.createElement('div'); host.id = 'toasts'; document.body.appendChild(host); }
    const el = document.createElement('div');
    el.className = `toast toast-${type}`;
    el.setAttribute('role', 'status');
    el.innerHTML = `${icon(type === 'err' ? 'alert' : type === 'info' ? 'bell' : 'check')}<span>${esc(msg)}</span>`;
    host.appendChild(el);
    requestAnimationFrame(() => el.classList.add('in'));
    setTimeout(() => { el.classList.remove('in'); setTimeout(() => el.remove(), 350); }, ms);
  }

  /* ------------------------------ Modal ------------------------------ */
  // نافذة منبثقة عامة: open({title, body(html), size, onMount, footer})
  let modalStack = [];
  function openModal({ title = '', body = '', size = 'md', footer = '', onMount, onClose, cls = '' } = {}) {
    const wrap = document.createElement('div');
    wrap.className = `modal-wrap ${cls}`;
    wrap.innerHTML = `
      <div class="modal-backdrop" data-close></div>
      <div class="modal modal-${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <header class="modal-head">
          <h3>${title}</h3>
          <button class="icon-btn" data-close aria-label="إغلاق">${icon('x')}</button>
        </header>
        <div class="modal-body">${body}</div>
        ${footer ? `<footer class="modal-foot">${footer}</footer>` : ''}
      </div>`;
    document.body.appendChild(wrap);
    document.body.classList.add('no-scroll');
    requestAnimationFrame(() => wrap.classList.add('in'));
    const close = () => {
      wrap.classList.remove('in');
      modalStack = modalStack.filter((m) => m !== api);
      if (!modalStack.length) document.body.classList.remove('no-scroll');
      setTimeout(() => wrap.remove(), 250);
      onClose && onClose();
    };
    wrap.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
    const api = { el: wrap, close, body: $('.modal-body', wrap) };
    modalStack.push(api);
    onMount && onMount(api);
    const first = wrap.querySelector('input,select,textarea,button:not([data-close])');
    first && setTimeout(() => first.focus({ preventScroll: true }), 60);
    return api;
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && modalStack.length) modalStack[modalStack.length - 1].close();
  });

  function confirmDialog(message, { okText = 'تأكيد', danger = true } = {}) {
    return new Promise((resolve) => {
      let done = false;
      const m = openModal({
        title: 'تأكيد الإجراء', size: 'sm',
        body: `<p class="confirm-text">${esc(message)}</p>`,
        footer: `<button class="btn btn-ghost" data-close>إلغاء</button>
                 <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(okText)}</button>`,
        onClose: () => { if (!done) resolve(false); }
      });
      m.el.querySelector('[data-ok]').addEventListener('click', () => { done = true; resolve(true); m.close(); });
    });
  }

  /* ------------------------------ Markdown-lite ------------------------------ */
  // محوّل بسيط وآمن: # عنوان، ## عنوان فرعي، - قائمة، 1. قائمة مرقمة، **غامق**، `رمز`، > ملاحظة
  function md(text) {
    const lines = String(text || '').split(/\r?\n/);
    let html = '', list = null;
    const inline = (s) => esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/`(.+?)`/g, '<code>$1</code>')
      .replace(/==(.+?)==/g, '<mark>$1</mark>');
    const closeList = () => { if (list) { html += `</${list}>`; list = null; } };
    for (const raw of lines) {
      const line = raw.trim();
      if (!line) { closeList(); continue; }
      let m;
      if ((m = line.match(/^###\s+(.*)/))) { closeList(); html += `<h5>${inline(m[1])}</h5>`; }
      else if ((m = line.match(/^##\s+(.*)/))) { closeList(); html += `<h4>${inline(m[1])}</h4>`; }
      else if ((m = line.match(/^#\s+(.*)/))) { closeList(); html += `<h3>${inline(m[1])}</h3>`; }
      else if ((m = line.match(/^>\s?(.*)/))) { closeList(); html += `<blockquote>${inline(m[1])}</blockquote>`; }
      else if ((m = line.match(/^[-•*]\s+(.*)/))) { if (list !== 'ul') { closeList(); html += '<ul>'; list = 'ul'; } html += `<li>${inline(m[1])}</li>`; }
      else if ((m = line.match(/^\d+[.)]\s+(.*)/))) { if (list !== 'ol') { closeList(); html += '<ol>'; list = 'ol'; } html += `<li>${inline(m[1])}</li>`; }
      else { closeList(); html += `<p>${inline(line)}</p>`; }
    }
    closeList();
    return html;
  }

  /* ------------------------------ IB MYP Constants ------------------------------ */
  const IB = {
    // حدود الدرجات من مجموع المعايير الأربعة (من 32) → الدرجة النهائية 1–7
    boundaries: [
      { grade: 1, min: 1, max: 5, label: 'محدود جداً', desc: 'إنتاج محدود الجودة، مع سوء فهم واضح لمعظم المفاهيم والسياقات، ونادراً ما يُظهر تفكيراً ناقداً أو إبداعياً.' },
      { grade: 2, min: 6, max: 9, label: 'محدود', desc: 'إنتاج محدود الجودة، يعبّر عن سوء فهم أو ثغرات كبيرة في فهم المفاهيم، مع تطبيق نادر للمعرفة والمهارات.' },
      { grade: 3, min: 10, max: 14, label: 'مقبول', desc: 'إنتاج مقبول الجودة، يعبّر عن فهم أساسي لمعظم المفاهيم مع ثغرات ملحوظة، ويبدأ في إظهار بعض التفكير الناقد.' },
      { grade: 4, min: 15, max: 18, label: 'جيد', desc: 'إنتاج جيد الجودة، يعبّر عن فهم أساسي لمعظم المفاهيم والسياقات مع قلة من الثغرات، وتطبيق المعرفة في مواقف مألوفة.' },
      { grade: 5, min: 19, max: 23, label: 'جيد جداً', desc: 'إنتاج جيد عموماً، يعبّر عن فهم متين للمفاهيم والسياقات، ويُظهر تفكيراً ناقداً وإبداعياً ونقل المعرفة لمواقف مألوفة وبعض غير المألوفة.' },
      { grade: 6, min: 24, max: 27, label: 'ممتاز', desc: 'إنتاج عالي الجودة وأحياناً مبتكر، يعبّر عن فهم واسع ومتعمّق، مع تفكير ناقد وإبداعي متقدم، ونقل للمعرفة في مواقف غير مألوفة.' },
      { grade: 7, min: 28, max: 32, label: 'متميّز', desc: 'إنتاج عالي الجودة ومبتكر باستمرار، يعبّر عن فهم شامل ومتعمّق، مع تفكير ناقد وإبداعي متطور جداً ونقل متقن للمعرفة في مواقف معقدة.' }
    ],
    gradeFor(total) {
      if (total <= 0) return { grade: 0, min: 0, max: 0, label: 'لم يُقيَّم', desc: 'أدخل درجاتك في المعايير الأربعة لحساب الدرجة النهائية.' };
      return this.boundaries.find((b) => total >= b.min && total <= b.max) || this.boundaries[6];
    },
    bandFor(score) {
      if (score <= 0) return 'لم يحقق المستوى';
      if (score <= 2) return 'المستوى 1–2: محدود';
      if (score <= 4) return 'المستوى 3–4: مقبول';
      if (score <= 6) return 'المستوى 5–6: جيد جداً';
      return 'المستوى 7–8: متميّز';
    },
    globalContexts: [
      { id: 'identities', ar: 'الهويات والعلاقات', en: 'Identities and relationships', hint: 'من أنا؟ من نحن؟' },
      { id: 'orientation', ar: 'التوجّه في الزمان والمكان', en: 'Orientation in space and time', hint: 'ما معنى "أين" و"متى"؟' },
      { id: 'expression', ar: 'التعبير الشخصي والثقافي', en: 'Personal and cultural expression', hint: 'ما طبيعة الإبداع والتعبير؟' },
      { id: 'innovation', ar: 'الابتكار العلمي والتقني', en: 'Scientific and technical innovation', hint: 'كيف نفهم العالم الذي نعيش فيه؟' },
      { id: 'globalization', ar: 'العولمة والاستدامة', en: 'Globalization and sustainability', hint: 'كيف يرتبط كل شيء ببعضه؟' },
      { id: 'fairness', ar: 'العدالة والتنمية', en: 'Fairness and development', hint: 'ماذا يعني أن نتشارك عالماً واحداً؟' }
    ],
    keyConcepts: [
      ['الجماليات', 'Aesthetics'], ['التغيير', 'Change'], ['التواصل', 'Communication'], ['المجتمعات', 'Communities'],
      ['الروابط', 'Connections'], ['الإبداع', 'Creativity'], ['الثقافة', 'Culture'], ['التطور', 'Development'],
      ['الشكل', 'Form'], ['التفاعلات العالمية', 'Global interactions'], ['الهوية', 'Identity'], ['العلاقات المنطقية', 'Logic'],
      ['وجهات النظر', 'Perspective'], ['العلاقات', 'Relationships'], ['الأنظمة', 'Systems'], ['الزمان والمكان والموقع', 'Time, place and space']
    ],
    learnerProfile: [
      { ar: 'باحث', en: 'Inquirer', emoji: '🔎' }, { ar: 'مطّلع', en: 'Knowledgeable', emoji: '📚' },
      { ar: 'مفكّر', en: 'Thinker', emoji: '🧠' }, { ar: 'متواصل', en: 'Communicator', emoji: '💬' },
      { ar: 'مبدئي', en: 'Principled', emoji: '⚖️' }, { ar: 'منفتح', en: 'Open-minded', emoji: '🌐' },
      { ar: 'راعٍ', en: 'Caring', emoji: '🤝' }, { ar: 'مقدام', en: 'Risk-taker', emoji: '🚀' },
      { ar: 'متوازن', en: 'Balanced', emoji: '🧘' }, { ar: 'متأمّل', en: 'Reflective', emoji: '🪞' }
    ],
    atl: ['مهارات التواصل', 'المهارات الاجتماعية', 'مهارات إدارة الذات', 'مهارات البحث', 'مهارات التفكير'],
    criteria: ['A', 'B', 'C', 'D']
  };

  /* ------------------------------ Small helpers ------------------------------ */
  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } finally { ta.remove(); }
    return Promise.resolve();
  }
  function download(filename, text, mime = 'application/json') {
    const blob = new Blob([text], { type: mime });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 100);
  }
  async function sha256(text) {
    if (window.crypto && crypto.subtle && window.isSecureContext) {
      const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    // احتياطي بسيط (غير تشفيري) في حال عدم توفر Web Crypto
    let h = 0; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
    return 'weak_' + (h >>> 0).toString(16);
  }
  /** مولّد أرقام شبه عشوائية ثابت (لتوليد بيانات حتمية) */
  function seeded(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
  /** اختيار عنصر "يومي" ثابت من قائمة بحسب تاريخ اليوم */
  function dailyPick(arr, date = new Date(), offset = 0) {
    if (!arr || !arr.length) return null;
    const n = Math.floor(startOfDay(date).getTime() / 86400000) + offset;
    return arr[((n % arr.length) + arr.length) % arr.length];
  }
  /** لون نص مناسب فوق لون خلفية */
  function hexA(hex, alpha) {
    const h = String(hex || '#6366f1').replace('#', '');
    const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
    const n = parseInt(f, 16);
    return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
  }

  window.MYP = {
    $, $$, esc, uid, clone, debounce, clamp, pad, icon, ICONS,
    LOCALE, DAY_NAMES, SCHOOL_DAYS, parseDate, toISODate, startOfDay, addDays, sameDay, daysBetween, weekStart,
    fmtDate, fmtShort, fmtFull, fmtRange, relDay, toMin, fmtTime,
    initTheme, applyTheme, toggleTheme, toast, openModal, confirmDialog, md, IB,
    copyText, download, sha256, seeded, dailyPick, hexA
  };
})();
