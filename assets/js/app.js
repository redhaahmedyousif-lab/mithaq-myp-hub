/* ==========================================================================
   ميثاق MYP — الواجهة الطلابية (Student App)
   --------------------------------------------------------------------------
   الأقسام:
   1) الحالة العامة والوقت          7) خزنة الملفات + المعاينة
   2) جواز MYP (النقاط والأوسمة)    8) الأنشطة والإنجازات
   3) الموجّه (Router)              9) أدوات IB (الحاسبة، الاستقصاء، أخطاء الأبطال)
   4) الرئيسية: الترحيب والقصص     10) وضع الإنقاذ SOS + بومودورو
   5) نبض اليوم، الحصة الآن،        11) لوحة البحث السريع (Ctrl+K)
      العد التنازلي، رادار الضغط    12) التشغيل والمؤقتات
   6) الجدول الذكي
   ========================================================================== */
(function () {
  'use strict';
  const {
    $, $$, esc, icon, md, IB, toast, openModal, fmtDate, fmtShort, fmtFull, fmtRange, relDay,
    parseDate, toISODate, startOfDay, addDays, sameDay, daysBetween, weekStart, toMin, fmtTime, pad,
    DAY_NAMES, dailyPick, hexA, copyText, debounce, clamp
  } = MYP;
  const CFG = window.MYP_CONFIG;

  /* ======================================================================
     1) الحالة العامة والوقت
     ====================================================================== */
  let D = Store.get();
  const LS = {
    section: 'mithaq-myp:section',
    seenStories: 'mithaq-myp:stories-seen',
    caught: 'mithaq-myp:caught-up',
    passport: 'mithaq-myp:passport',
    interested: 'mithaq-myp:interested',
    announce: 'mithaq-myp:announce-dismissed',
    sosChecks: 'mithaq-myp:sos-checks'
  };
  const readLS = (k, def) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? def; } catch { return def; } };
  const writeLS = (k, v) => localStorage.setItem(k, JSON.stringify(v));

  const state = {
    route: 'home',
    section: localStorage.getItem(LS.section) || D.settings.defaultSection || (D.sections[0] && D.sections[0].id),
    pulseTab: 'summary',
    cdScope: 'mine',
    cdSelected: null,
    radarWeek: 0,
    ttHidden: new Set(),
    ttDay: null,
    vault: { q: '', subject: 'all', criterion: 'all', type: 'all', tags: new Set(), path: [], mode: 'tree' },
    evCat: 'all',
    tool: 'calc',
    wisdomSubject: 'all',
    calc: { subject: 'math', scores: { A: 0, B: 0, C: 0, D: 0 } },
    inquirySeed: 0
  };

  /** الوقت الحالي — يمكن محاكاته للتجربة: index.html?now=2026-12-07T08:10 */
  const NOW_OVERRIDE = new URLSearchParams(location.search).get('now');
  const nowOffset = NOW_OVERRIDE ? parseDate(NOW_OVERRIDE) - Date.now() : 0;
  const now = () => new Date(Date.now() + nowOffset);

  const subj = (id) => Store.subject(id);
  /** علامة المادة: مربع صغير بلون المادة (بديل الإيموجي) */
  const mk = (x) => (x ? `<i class="sm-mark" style="--c:${x.color}"></i>` : '');
  const curSection = () => D.sections.find((s) => s.id === state.section) || D.sections[0];
  const forSection = (item) => !item.section || item.section === 'all' || item.section === state.section;
  const classPeriods = () => D.periods.filter((p) => p.kind === 'class');

  /** هل التاريخ ضمن إجازة رسمية؟ يعيد المحطة إن وُجدت */
  function holidayOn(date) {
    return D.countdown.find((c) => c.type === 'holiday' && date >= parseDate(c.start) && date <= parseDate(c.end || c.start, true));
  }
  /** خانة الجدول لشعبة/يوم/فهرس حصة */
  function slot(sectionId, day, idx) {
    const t = D.timetable[sectionId];
    const cell = t && t[day] && t[day][idx];
    if (!cell || !cell.subject) return null;
    const s = subj(cell.subject);
    return { ...cell, s, teacher: cell.teacher || s.teacher || '', room: cell.room || s.room || (curSection() && curSection().homeroom) || '' };
  }
  /** اليوم الدراسي التالي (أو اليوم إن كان دراسياً ولم ينتهِ) */
  function nextSchoolDay(from = now(), includeToday = true) {
    const lastEnd = toMin((D.periods[D.periods.length - 1] || { end: '13:10' }).end);
    for (let i = includeToday ? 0 : 1; i < 30; i++) {
      const d = addDays(startOfDay(from), i);
      if (d.getDay() > 4) continue;
      if (holidayOn(d)) continue;
      if (i === 0 && from.getHours() * 60 + from.getMinutes() >= lastEnd) continue;
      return d;
    }
    return null;
  }
  const subjectOptions = (sel, withAll = true, allLabel = 'كل المواد') =>
    (withAll ? `<option value="all">${allLabel}</option>` : '') +
    D.subjects.map((s) => `<option value="${s.id}" ${s.id === sel ? 'selected' : ''}>${esc(s.name)}</option>`).join('');

  /* ======================================================================
     2) جواز MYP — النقاط والأوسمة (محلي على جهاز الطالب)
     ====================================================================== */
  const BADGES = [
    { id: 'first', name: 'خطوة أولى', emoji: '', lp: 'مقدام', test: (s) => s.visits >= 1, hint: 'زر المنصة لأول مرة' },
    { id: 'streak', name: 'مواظب', emoji: '', lp: 'متوازن', test: (s, p) => p.days.length >= 3, hint: 'زر المنصة في 3 أيام مختلفة' },
    { id: 'reader', name: 'قارئ نهم', emoji: '', lp: 'مطّلع', test: (s) => s.files >= 5, hint: 'عاين 5 ملفات من الخزنة' },
    { id: 'inquirer', name: 'مستقصٍ', emoji: '', lp: 'باحث', test: (s) => s.inquiry >= 3, hint: 'ولّد أسئلة استقصاء 3 مرات' },
    { id: 'focus', name: 'مركّز', emoji: '', lp: 'متأمّل', test: (s) => s.pomodoro >= 2, hint: 'أكمل جلستي بومودورو' },
    { id: 'planner', name: 'مخطط ذكي', emoji: '', lp: 'مفكّر', test: (s) => s.calc >= 3, hint: 'استخدم حاسبة المعايير 3 مرات' },
    { id: 'wise', name: 'حكيم', emoji: '', lp: 'منفتح', test: (s) => s.wisdom >= 5, hint: 'اقلب 5 بطاقات من أخطاء الأبطال' },
    { id: 'early', name: 'صباحي', emoji: '', lp: 'متواصل', test: (s) => s.stories >= 5, hint: 'شاهد 5 قصص من كبسولة الصباح' },
    { id: 'explorer', name: 'مستكشف', emoji: '', lp: 'راعٍ', test: (s) => s.events >= 2, hint: 'أبدِ اهتمامك بفعاليتين' },
    { id: 'catchup', name: 'لا شيء يفوتني', emoji: '', lp: 'مبدئي', test: (s) => s.caught >= 3, hint: 'عوّض 3 حصص فائتة' },
    { id: 'legend', name: 'أسطورة MYP', emoji: '', lp: '', test: (s, p) => p.badges.length >= 7, hint: 'اجمع 7 أوسمة' }
  ];
  const LEVELS = [
    { min: 0, name: 'مبتدئ فضولي' }, { min: 60, name: 'باحث صاعد' }, { min: 150, name: 'مفكّر ناقد' },
    { min: 300, name: 'قائد تعلّم' }, { min: 600, name: 'ملهم MYP' }
  ];
  const Passport = {
    get() {
      const p = readLS(LS.passport, null) || {};
      return Object.assign({ name: '', id: 'MYP-' + Math.random().toString(36).slice(2, 7).toUpperCase(), points: 0, badges: [], days: [], stats: {} }, p);
    },
    save(p) { writeLS(LS.passport, p); },
    award(stat, pts = 5, silent = false) {
      const p = this.get();
      p.stats[stat] = (p.stats[stat] || 0) + 1;
      p.points += pts;
      const newOnes = BADGES.filter((b) => !p.badges.includes(b.id) && b.test(Object.assign({ visits: 0, files: 0, inquiry: 0, pomodoro: 0, calc: 0, wisdom: 0, stories: 0, events: 0, caught: 0 }, p.stats), p));
      newOnes.forEach((b) => { p.badges.push(b.id); p.points += 20; });
      this.save(p);
      if (!silent) newOnes.forEach((b, i) => setTimeout(() => celebrate(`وسام جديد: ${b.name} (+20)`), 300 + i * 900));
      if (state.route === 'passport') renderPassport();
      return p;
    },
    level(points) {
      let cur = LEVELS[0], next = null;
      LEVELS.forEach((l, i) => { if (points >= l.min) { cur = l; next = LEVELS[i + 1] || null; } });
      return { cur, next, pct: next ? Math.round(((points - cur.min) / (next.min - cur.min)) * 100) : 100 };
    },
    visit() {
      const p = this.get(); const today = toISODate(new Date());
      if (!p.days.includes(today)) { p.days.push(today); p.days = p.days.slice(-60); this.save(p); this.award('visits', 2, true); }
      else this.save(p);
    }
  };

  /** احتفال صغير مع قصاصات ملونة */
  function celebrate(msg) {
    toast(msg, 'ok', 3200);
    const host = document.createElement('div'); host.className = 'confetti'; document.body.appendChild(host);
    const colors = ['#1D4ED8', '#3B82F6', '#9CA3AF', '#111827', '#D1D5DB'];
    for (let i = 0; i < 40; i++) {
      const c = document.createElement('i');
      c.style.cssText = `--x:${(Math.random() - .5) * 600}px;--y:${-200 - Math.random() * 300}px;--r:${Math.random() * 720}deg;background:${colors[i % 5]};left:50%;animation-delay:${Math.random() * .2}s`;
      host.appendChild(c);
    }
    setTimeout(() => host.remove(), 1600);
  }

  /* ======================================================================
     3) الموجّه (Router) — تنقل بالـ hash مع انتقالات سلسة
     ====================================================================== */
  const ROUTES = ['home', 'timetable', 'vault', 'events', 'tools', 'passport'];
  function route() {
    const [r, sub] = location.hash.replace('#', '').split('/');
    if (!ROUTES.includes(r)) {
      // روابط داخلية للرئيسية مثل #countdown
      if (r && document.getElementById(r)) { showView('home'); setTimeout(() => document.getElementById(r).scrollIntoView({ behavior: 'smooth', block: 'center' }), 60); return; }
      showView('home'); return;
    }
    if (r === 'tools' && sub) state.tool = sub;
    if (r === 'vault' && sub) { state.vault.subject = sub; state.vault.path = [sub]; }
    showView(r);
  }
  function showView(r) {
    const changed = state.route !== r;
    state.route = r;
    $$('.view').forEach((v) => {
      const on = v.dataset.view === r;
      v.hidden = !on;
      if (on && changed) { v.classList.remove('enter'); void v.offsetWidth; v.classList.add('enter'); }
    });
    $$('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === r));
    moveInk();
    if (changed) window.scrollTo({ top: 0, behavior: 'instant' in window ? 'instant' : 'auto' });
    renderRoute(r);
  }
  function moveInk() {
    const nav = $('.nav-desktop'); const a = $('.nav-desktop a.active'); const ink = $('.nav-ink');
    if (!nav || !a || !ink) return;
    const nr = nav.getBoundingClientRect(), ar = a.getBoundingClientRect();
    ink.style.width = ar.width + 'px';
    ink.style.transform = `translateX(${ar.left - nr.left}px)`;
  }
  function renderRoute(r) {
    ({ home: renderHome, timetable: renderTimetable, vault: renderVault, events: renderEvents, tools: renderTools, passport: renderPassport }[r] || renderHome)();
  }

  /* ======================================================================
     4) الرئيسية: الترحيب + كبسولة القصص
     ====================================================================== */
  function renderHome() {
    renderHero();
    renderKpis();
    renderStoriesRow();
    renderPulse();
    renderNow();
    renderCountdown();
    renderRadar();
    renderTerm();
    renderWisdomSpot();
  }

  function renderHero() {
    const n = now(); const h = n.getHours();
    $('#heroGreeting').textContent = h < 12 ? 'صباح الخير' : h < 17 ? 'نهارك سعيد' : 'مساء الخير';
    const p = Passport.get();
    if (p.name) $('#heroGreeting').textContent += '،' + p.name.split(' ')[0];
    $('#heroDate').textContent = fmtFull(n);
    const isWeekend = n.getDay() > 4;
    const hol = holidayOn(startOfDay(n));
    const sec = curSection();
    let sub = `${sec ? sec.myp + ' · ' + sec.name : ''}`;
    if (hol) sub = `اليوم ${hol.title} — استمتع بإجازتك.`;
    else if (isWeekend) sub = 'عطلة نهاية الأسبوع — استرح، وراجع خطتك للأسبوع القادم بهدوء.';
    $('#heroSub').textContent = sub;
    $('#sectionSelect').innerHTML = D.sections.map((s) => `<option value="${s.id}" ${s.id === state.section ? 'selected' : ''}>${esc(s.myp)} — ${esc(s.name)}</option>`).join('');
  }

  /** شريط المؤشرات: حصص اليوم، تقييمات الأسبوع، أقرب محطة، نقاط الجواز */
  function renderKpis() {
    const el = $('#homeKpis'); if (!el) return;
    const n = now();
    const day = nextSchoolDay();
    const isToday = day && sameDay(day, n);
    const classes = day ? classPeriods().filter((p, i) => slot(state.section, day.getDay(), i)).length : 0;
    const week = D.assessments.filter(forSection).filter((a) => { const d = daysBetween(n, parseDate(a.date)); return d >= 0 && d <= 7; });
    const next = countdownItems('mine').find((c) => c.status !== 'past');
    const nextDays = next ? Math.max(0, daysBetween(n, next.startD)) : null;
    const p = Passport.get(); const lv = Passport.level(p.points);
    const files = (D.files || []).length;
    const k = (ic, label, val, sub, href) => `<a class="kpi" href="${href}"><span class="kpi-label">${icon(ic)}${label}</span><b class="kpi-val en">${val}</b><small class="kpi-sub">${sub}</small></a>`;
    el.innerHTML = [
      k('calendar', isToday ? 'حصص اليوم' : 'حصص اليوم الدراسي القادم', classes, day ? `${DAY_NAMES[day.getDay()]} ${fmtShort(day)}` : '—', '#timetable'),
      k('flame', 'تقييمات خلال 7 أيام', week.length, week.length ? esc(week.sort((a, b) => a.date.localeCompare(b.date))[0].title) : 'لا تسليمات قريبة', '#home'),
      k('clock', 'أقرب محطة', nextDays == null ? '—' : nextDays, next ? `${nextDays === 0 ? 'جارية الآن' : 'يوماً'} · ${esc(next.title)}` : 'لا محطات قادمة', '#home'),
      k('folder', 'ملفات في الخزنة', files, 'ملخصات ونماذج وأوراق عمل', '#vault'),
      k('idcard', 'نقاط جوازي', p.points, `المستوى: ${esc(lv.cur.name)}`, '#passport')
    ].join('');
  }

  /** بناء القصص: جدول اليوم + التسليمات + مصطلح IB + العد التنازلي + القصص المخصصة */
  function buildStories() {
    const list = [];
    const day = nextSchoolDay();
    if (day) {
      const isToday = sameDay(day, now());
      const rows = classPeriods().map((p, i) => ({ p, sl: slot(state.section, day.getDay(), i) })).filter((x) => x.sl);
      list.push({
        id: 'auto-schedule', ic: 'calendar', emoji: '', ring: '#7c5cff', label: 'جدولي',
        title: isToday ? 'جدولك اليوم' : `جدول ${DAY_NAMES[day.getDay()]}`,
        html: `<p class="st-sub">${fmtDate(day)}</p><ul class="st-list">${rows.map((x) => `<li><span class="st-time en">${x.p.start}</span><span>${mk(x.sl.s)}</span><b>${esc(x.sl.s.name)}</b></li>`).join('')}</ul>`
      });
    }
    const due = D.assessments.filter(forSection).filter((a) => { const d = daysBetween(now(), parseDate(a.date)); return d >= 0 && d <= 7; }).sort((a, b) => a.date.localeCompare(b.date));
    list.push({
      id: 'auto-due', ic: 'flame', emoji: '', ring: '#f43f5e', label: 'تسليمات',
      title: due.length ? `${due.length} تقييمات خلال 7 أيام` : 'لا تسليمات قريبة',
      html: due.length ? `<ul class="st-list">${due.map((a) => `<li><span class="st-pill">${relDay(a.date, now())}</span><span>${mk(subj(a.subject))}</span><b>${esc(a.title)}</b></li>`).join('')}</ul>` : '<p class="st-big">استغل الوقت في مراجعة خفيفة أو قراءة ممتعة</p>'
    });
    const term = dailyPick(D.terms, now());
    if (term) list.push({
      id: 'auto-term', ic: 'bulb', emoji: '', ring: '#22d3ee', label: 'مصطلح IB',
      title: 'مصطلح IB اليوم',
      html: `<p class="st-term en">${esc(term.en)}</p><p class="st-term-ar">${esc(term.ar)}</p><p class="st-big">${esc(term.def)}</p>${term.example ? `<p class="st-ex">مثال: ${esc(term.example)}</p>` : ''}`
    });
    const cd = countdownItems('mine').find((c) => c.status !== 'past');
    if (cd) list.push({
      id: 'auto-cd', ic: 'clock', emoji: cd.emoji || '', ring: '#f59e0b', label: 'العد',
      title: cd.title,
      html: `<p class="st-count">${Math.max(0, daysBetween(now(), cd.startD))}</p><p class="st-big">${cd.status === 'ongoing' ? 'جارٍ الآن' : 'يوماً متبقياً'}</p><p class="st-sub">${fmtRange(cd.start, cd.end)}</p>`
    });
    D.stories.filter((s) => s.active !== false).forEach((s) => list.push({
      id: s.id, ic: 'sparkles', emoji: s.emoji || '', ring: s.color || '#f472b6', label: s.title.split(' ')[0], title: s.title, color: s.color,
      html: `<p class="st-big">${esc(s.body)}</p>`
    }));
    return list;
  }
  function renderStoriesRow() {
    const stories = buildStories();
    const seen = readLS(LS.seenStories, {});
    const key = toISODate(now());
    const seenToday = seen[key] || [];
    $('#storiesRow').innerHTML = stories.map((s, i) => `
      <button class="story ${seenToday.includes(s.id) ? 'seen' : ''}" data-story="${i}" style="--ring:${s.ring}">
        <span class="story-ring"><span class="story-emoji">${icon(s.ic)}</span></span>
        <small>${esc(s.label)}</small>
      </button>`).join('');
  }

  /** عارض القصص بملء الشاشة */
  function openStories(startIndex = 0) {
    const stories = buildStories();
    let i = startIndex, timer = null, startT = 0, elapsed = 0, paused = false;
    const DURATION = 6500;
    const el = document.createElement('div');
    el.className = 'story-viewer';
    el.innerHTML = `
      <div class="sv-inner">
        <div class="sv-bars">${stories.map(() => '<span><i></i></span>').join('')}</div>
        <div class="sv-head"><span class="sv-avatar"></span><b class="sv-label"></b><span class="spacer"></span><button class="icon-btn sm sv-close" aria-label="إغلاق">${icon('x')}</button></div>
        <div class="sv-card"></div>
        <button class="sv-nav sv-prev" aria-label="السابق"></button><button class="sv-nav sv-next" aria-label="التالي"></button>
        <p class="sv-hint">اضغط مطولاً للإيقاف · اسحب للتنقل</p>
      </div>`;
    document.body.appendChild(el); document.body.classList.add('no-scroll');
    requestAnimationFrame(() => el.classList.add('in'));
    const markSeen = (id) => {
      const seen = readLS(LS.seenStories, {}); const k = toISODate(now());
      seen[k] = seen[k] || [];
      if (!seen[k].includes(id)) { seen[k].push(id); Object.keys(seen).forEach((d) => { if (d !== k) delete seen[d]; }); writeLS(LS.seenStories, seen); Passport.award('stories', 2, false); }
    };
    function show() {
      const s = stories[i];
      $$('.sv-bars span', el).forEach((b, j) => { b.classList.toggle('done', j < i); b.classList.toggle('cur', j === i); b.querySelector('i').style.width = j < i ? '100%' : '0%'; });
      $('.sv-avatar', el).innerHTML = icon(s.ic);
      $('.sv-label', el).textContent = s.label;
      const card = $('.sv-card', el);
      card.style.setProperty('--sc', s.ring);
      card.innerHTML = `<div class="sv-emoji">${icon(s.ic)}</div><h3>${esc(s.title)}</h3>${s.html}`;
      card.classList.remove('pop'); void card.offsetWidth; card.classList.add('pop');
      markSeen(s.id);
      elapsed = 0; startT = performance.now(); paused = false;
    }
    function tick(t) {
      if (!el.isConnected) return;
      if (!paused) {
        const p = Math.min(1, (elapsed + (t - startT)) / DURATION);
        const bar = $$('.sv-bars span i', el)[i]; if (bar) bar.style.width = p * 100 + '%';
        if (p >= 1) { next(); }
      }
      timer = requestAnimationFrame(tick);
    }
    const next = () => { if (i < stories.length - 1) { i++; show(); } else close(); };
    const prev = () => { if (i > 0) { i--; show(); } else show(); };
    const pause = () => { if (!paused) { elapsed += performance.now() - startT; paused = true; } };
    const resume = () => { if (paused) { startT = performance.now(); paused = false; } };
    function close() {
      cancelAnimationFrame(timer); el.classList.remove('in'); document.removeEventListener('keydown', onKey);
      setTimeout(() => { el.remove(); if (!$('.modal-wrap')) document.body.classList.remove('no-scroll'); }, 250);
      renderStoriesRow();
    }
    const onKey = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowLeft') next(); if (e.key === 'ArrowRight') prev(); };
    document.addEventListener('keydown', onKey);
    $('.sv-close', el).onclick = close;
    // في RTL: الجهة اليسرى = التالي
    $('.sv-next', el).onclick = next; $('.sv-prev', el).onclick = prev;
    let holdT, sx = 0;
    el.addEventListener('pointerdown', (e) => { sx = e.clientX; holdT = setTimeout(pause, 180); });
    el.addEventListener('pointerup', (e) => { clearTimeout(holdT); resume(); const dx = e.clientX - sx; if (Math.abs(dx) > 60) (dx > 0 ? prev : next)(); });
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    show(); timer = requestAnimationFrame(tick);
  }

  /* ======================================================================
     5-a) نبض اليوم (الملخص / ما فاتك / التنبيهات)
     ====================================================================== */
  function renderPulse() {
    const P = D.pulse;
    const lessons = (P.lessons || []).filter(forSection);
    $('#pulseMood').textContent = P.mood || '';
    $('#alertsCount').textContent = (P.alerts || []).length || '';
    $$('#pulseTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === state.pulseTab));
    const body = $('#pulseBody');
    const pd = parseDate(P.date);
    const stale = pd && daysBetween(pd, now());

    if (state.pulseTab === 'summary') {
      const upcoming = D.assessments.filter(forSection)
        .filter((a) => { const d = daysBetween(now(), parseDate(a.date)); return d >= 0 && d <= 10; })
        .sort((a, b) => a.date.localeCompare(b.date));
      body.innerHTML = `
        <div class="pulse-headline">
          <span class="pulse-date">${pd ? fmtDate(pd) : ''}${stale ? ` · <em>${relDay(pd, now())}</em>` : ' · <em>مباشر</em>'}</span>
          <p>${esc(P.headline)}</p>
        </div>
        <div class="pulse-cols">
          <div>
            <h4 class="mini-title">${icon('book')} الدروس المشروحة</h4>
            <ol class="lesson-timeline">
              ${lessons.map((l) => { const s = subj(l.subject); return `
                <li style="--c:${s.color}">
                  <span class="lt-dot"></span>
                  <div><small>${esc(l.period)} · ${mk(s)} ${esc(s.name)}</small><b>${esc(l.title)}</b><p>${esc(l.summary)}</p></div>
                </li>`; }).join('') || '<li class="empty">لا دروس مسجلة بعد.</li>'}
            </ol>
          </div>
          <div>
            <h4 class="mini-title">${icon('flame')} التسليمات القادمة</h4>
            <ul class="due-list">
              ${upcoming.map((a) => { const s = subj(a.subject); const d = daysBetween(now(), parseDate(a.date)); return `
                <li class="${d <= 1 ? 'hot' : d <= 3 ? 'warm' : ''}" data-assess="${a.id}">
                  <span class="due-ico">${mk(s)}</span>
                  <div class="grow"><b class="truncate">${esc(a.title)}</b><small>${esc(s.name)} · المعيار ${esc(a.criteria)}</small></div>
                  <span class="due-when">${relDay(a.date, now())}</span>
                </li>`; }).join('') || '<li class="empty">لا تسليمات خلال 10 أيام</li>'}
            </ul>
          </div>
        </div>`;
    } else if (state.pulseTab === 'missed') {
      const caught = readLS(LS.caught, {});
      const key = P.date;
      const done = caught[key] || [];
      const pct = lessons.length ? Math.round((done.length / lessons.length) * 100) : 0;
      body.innerHTML = `
        <div class="catchup-head">
          <div><b>غبت يوم ${pd ? fmtDate(pd, { weekday: 'long', day: 'numeric', month: 'long' }) : ''}؟</b><p class="muted">كل ما تحتاجه لتعويض الحصص في مكان واحد.</p></div>
          <div class="catchup-meter"><span style="--p:${pct}%"></span><small>عوّضت ${done.length} من ${lessons.length}</small></div>
        </div>
        <div class="acc">
          ${lessons.map((l, i) => { const s = subj(l.subject); const isDone = done.includes(l.id); const a = D.assessments.find((x) => x.id === l.assessmentId); return `
            <details class="acc-item ${isDone ? 'done' : ''}" style="--c:${s.color}" ${i === 0 ? 'open' : ''}>
              <summary><span class="acc-ico">${mk(s)}</span><div class="grow"><small>${esc(l.period)} · ${esc(s.name)}</small><b>${esc(l.title)}</b></div><span class="acc-check">${icon('check')}</span>${icon('chevD', 'acc-chev')}</summary>
              <div class="acc-body">
                <p>${esc(l.summary)}</p>
                ${l.homework ? `<div class="kv"><span>الواجب</span><p>${esc(l.homework)}</p></div>` : ''}
                ${l.catchup ? `<div class="kv tip"><span>نصيحة للتعويض</span><p>${esc(l.catchup)}</p></div>` : ''}
                <div class="row wrap acc-actions">
                  ${(l.fileIds || []).map((fid) => { const f = Store.file(fid); return f ? `<button class="btn btn-soft btn-sm" data-preview="${f.id}">${icon('file')} ${esc(f.title)}</button>` : ''; }).join('')}
                  ${a ? `<button class="btn btn-ghost btn-sm" data-assess="${a.id}">${icon('target')} ${esc(a.title)} · ${relDay(a.date, now())}</button>` : ''}
                  <span class="spacer"></span>
                  <label class="check"><input type="checkbox" data-caught="${l.id}" ${isDone ? 'checked' : ''}> تمت المراجعة</label>
                </div>
              </div>
            </details>`; }).join('') || '<div class="empty">لا توجد حصص مسجلة لهذا اليوم.</div>'}
        </div>`;
    } else {
      const lv = { urgent: ['danger', 'عاجل', 'alert'], info: ['info', 'معلومة', 'bell'], success: ['ok', 'تهنئة', 'trophy'] };
      body.innerHTML = `<div class="alerts">${(P.alerts || []).map((a) => { const [cls, lbl, ic] = lv[a.level] || lv.info; const s = a.subject ? subj(a.subject) : null; return `
        <div class="alert alert-${cls}">
          <span class="alert-ico">${icon(ic)}</span>
          <div class="grow"><div class="row wrap"><span class="badge ${cls}">${lbl}</span><b>${esc(a.from)}</b>${s ? `<span class="muted">· ${mk(s)} ${esc(s.name)}</span>` : ''}</div><p>${esc(a.text)}</p></div>
        </div>`; }).join('') || '<div class="empty">لا تنبيهات حالياً</div>'}</div>`;
    }
  }

  /** نافذة تفاصيل تقييم */
  function openAssessment(id) {
    const a = D.assessments.find((x) => x.id === id); if (!a) return;
    const s = subj(a.subject);
    const kinds = { summative: 'تقييم ختامي', formative: 'تقييم تكويني', quiz: 'اختبار قصير', project: 'مشروع' };
    const related = D.files.filter((f) => f.subject === a.subject && a.criteria.includes(f.criterion));
    openModal({
      title: `${mk(s)} ${esc(a.title)}`, size: 'md',
      body: `
        <div class="assess-meta">
          <div><small>الموعد</small><b>${fmtFull(parseDate(a.date))}</b><span class="badge accent">${relDay(a.date, now())}</span></div>
          <div><small>النوع</small><b>${kinds[a.kind] || a.kind}</b></div>
          <div><small>المعايير</small><b>${a.criteria.split(',').map((c) => `<span class="crit crit-${c.trim()}">${c.trim()}</span>`).join(' ')}</b></div>
        </div>
        ${a.criteria.split(',').map((c) => `<p class="muted">المعيار ${c.trim()}: ${esc((s.criteria || {})[c.trim()] || '')}</p>`).join('')}
        ${a.notes ? `<div class="kv tip"><span>ملاحظات المعلم</span><p>${esc(a.notes)}</p></div>` : ''}
        <h4 class="mini-title" style="margin-top:16px">${icon('folder')} ملفات تساعدك</h4>
        <div class="row wrap">${related.map((f) => `<button class="btn btn-soft btn-sm" data-preview="${f.id}">${esc(f.title)}</button>`).join('') || '<span class="muted">لا ملفات مرتبطة بعد.</span>'}</div>`,
      footer: `<button class="btn btn-primary" data-sos-subject="${a.subject}">${icon('lifebuoy')} ابدأ وضع الإنقاذ لهذه المادة</button>`
    });
  }

  /* ======================================================================
     5-b) الحصة الآن / التالية
     ====================================================================== */
  function renderNow() {
    const el = $('#nowCard'); if (!el) return;
    const n = now(); const mins = n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60;
    const day = n.getDay();
    const hol = holidayOn(startOfDay(n));
    const cps = classPeriods();
    let html = '';
    const head = `<div class="card-head"><div class="card-title"><span class="title-ico">${icon('clock')}</span> الحصة الآن</div><span class="clock en" id="liveClock">${pad(n.getHours())}:${pad(n.getMinutes())}</span></div>`;
    const firstStart = toMin(D.periods[0].start), lastEnd = toMin(D.periods[D.periods.length - 1].end);
    const nextDayCard = (label) => {
      const nd = nextSchoolDay(n, false); if (!nd) return '';
      const first = slot(state.section, nd.getDay(), 0);
      return `<div class="now-next"><small>${label} · ${DAY_NAMES[nd.getDay()]} ${fmtShort(nd)}</small>
        ${first ? `<div class="nn-row"><span class="nn-ico">${mk(first.s)}</span><div><b>${esc(first.s.name)}</b><small>${fmtTime(cps[0].start)} · ${esc(first.room)}</small></div></div>` : ''}</div>`;
    };
    if (hol || day > 4 || mins >= lastEnd) {
      const msg = hol ? hol.title : day > 4 ? 'عطلة نهاية الأسبوع' : 'انتهى اليوم الدراسي';
      html = `${head}<div class="now-idle"><div class="now-emoji">${icon(hol ? 'sun' : 'moon')}</div><b>${esc(msg)}</b><p class="muted">لا توجد حصص الآن.</p></div>${nextDayCard('أول حصة')}`;
    } else if (mins < firstStart) {
      const first = slot(state.section, day, 0);
      html = `${head}<div class="now-idle"><div class="now-emoji">${icon('sun')}</div><b>اليوم يبدأ بعد ${Math.ceil(firstStart - mins)} دقيقة</b><p class="muted">الطابور الصباحي ${fmtTime(D.periods[0].start)}</p></div>
        ${first ? `<div class="now-next"><small>الحصة الأولى</small><div class="nn-row"><span class="nn-ico">${mk(first.s)}</span><div><b>${esc(first.s.name)}</b><small>${esc(first.teacher)} · ${esc(first.room)}</small></div></div></div>` : ''}`;
    } else {
      const cur = D.periods.find((p) => mins >= toMin(p.start) && mins < toMin(p.end));
      const curIdx = cur ? cps.indexOf(cur) : -1;
      const nextP = D.periods.find((p) => toMin(p.start) >= (cur ? toMin(cur.end) : mins) && p.kind === 'class');
      const nextIdx = nextP ? cps.indexOf(nextP) : -1;
      const cs = curIdx >= 0 ? slot(state.section, day, curIdx) : null;
      const ns = nextIdx >= 0 ? slot(state.section, day, nextIdx) : null;
      const prog = cur ? ((mins - toMin(cur.start)) / (toMin(cur.end) - toMin(cur.start))) * 100 : 0;
      const left = cur ? Math.ceil(toMin(cur.end) - mins) : 0;
      const color = cs ? cs.s.color : 'var(--accent)';
      html = `${head}
        <div class="now-main" style="--c:${color}">
          <div class="now-ico">${cs ? mk(cs.s) : icon(cur && cur.kind === 'break' ? 'coffee' : 'bell')}</div>
          <div class="grow">
            <small>${cur ? esc(cur.label) : ''} · ${cur ? fmtTime(cur.start) + ' – ' + fmtTime(cur.end) : ''}</small>
            <b>${cs ? esc(cs.s.name) : cur ? esc(cur.label) : '—'}</b>
            ${cs ? `<p class="muted">${esc(cs.teacher)} · ${esc(cs.room)}</p>` : ''}
          </div>
        </div>
        <div class="now-bar"><span style="width:${prog}%;background:${color}"></span></div>
        <p class="now-left">متبقٍ <b>${left}</b> دقيقة</p>
        ${ns ? `<div class="now-next"><small>التالية · ${fmtTime(nextP.start)}</small><div class="nn-row"><span class="nn-ico">${mk(ns.s)}</span><div><b>${esc(ns.s.name)}</b><small>${esc(ns.teacher)} · ${esc(ns.room)}</small></div></div></div>` : '<div class="now-next"><small>التالية</small><b>نهاية اليوم الدراسي </b></div>'}`;
    }
    el.innerHTML = html + `<a href="#timetable" class="card-link">الجدول الكامل ${icon('chevL')}</a>`;
  }

  /* ======================================================================
     5-c) العد التنازلي الذكي
     ====================================================================== */
  function countdownItems(scope = state.cdScope) {
    const level = (curSection() || {}).level || 'transfer';
    const n = now();
    const base = D.countdown.map((c) => ({ ...c }));
    D.assessments.filter((a) => a.countdown && forSection(a)).forEach((a) => base.push({ id: 'a-' + a.id, title: a.title, start: a.date, end: a.date, type: 'custom', audience: 'all' }));
    return base
      .filter((c) => scope === 'all' || c.audience === 'all' || c.audience === level)
      .map((c) => {
        const startD = parseDate(c.start), endD = parseDate(c.end || c.start, true);
        const status = n < startD ? 'upcoming' : n <= endD ? 'ongoing' : 'past';
        return { ...c, startD, endD, status };
      })
      .sort((a, b) => a.startD - b.startD);
  }
  function renderCountdown() {
    const items = countdownItems();
    const active = items.filter((c) => c.status !== 'past');
    $$('#cdScope button').forEach((b) => b.classList.toggle('active', b.dataset.scope === state.cdScope));
    let sel = active.find((c) => c.id === state.cdSelected) || active.find((c) => c.status === 'ongoing') || active[0];
    if (!sel) { $('#cdMain').innerHTML = '<div class="empty">لا محطات قادمة</div>'; $('#cdChips').innerHTML = ''; return; }
    state.cdSelected = sel.id;
    const typeLbl = { holiday: ['إجازة', 'ok'], exam: ['امتحانات', 'danger'], milestone: ['محطة', 'info'], custom: ['تقييم', 'accent'] };
    const [tl, tc] = typeLbl[sel.type] || typeLbl.milestone;
    $('#cdMain').innerHTML = `
      <div class="cd-hero cd-${sel.type}">
        <div class="cd-title"><div><span class="badge ${tc}">${tl}</span>${sel.status === 'ongoing' ? '<span class="badge warn"><span class="live-dot"></span> جارٍ الآن — ينتهي بعد</span>' : ''}<h3>${esc(sel.title)}</h3><small class="muted">${fmtRange(sel.start, sel.end)}</small></div></div>
        <div class="digits" id="cdDigits">
          ${['days', 'hours', 'mins', 'secs'].map((k, i) => `<div class="digit"><b data-k="${k}">--</b><small>${['يوم', 'ساعة', 'دقيقة', 'ثانية'][i]}</small></div>`).join('<span class="colon">:</span>')}
        </div>
      </div>`;
    $('#cdChips').innerHTML = active.slice(0, 12).map((c) => `
      <button class="chip cd-chip ${c.id === sel.id ? 'active' : ''}" data-cd="${c.id}">${esc(c.title.length > 28 ? c.title.slice(0, 27) + '…' : c.title)} <span class="muted">${c.status === 'ongoing' ? 'الآن' : relDay(c.startD, now())}</span></button>`).join('');
    // تقدّم العام الدراسي
    const ys = parseDate(D.settings.yearStart || '2026-09-06'), ye = parseDate(D.settings.yearEnd || '2027-05-27', true);
    const pct = clamp(((now() - ys) / (ye - ys)) * 100, 0, 100);
    $('#yearProgress').innerHTML = `<div class="row"><small>تقدّم العام الدراسي ${CFG.ACADEMIC_YEAR}</small><span class="spacer"></span><b class="en">${pct.toFixed(1)}%</b></div><div class="yp-bar"><span style="width:${pct}%"></span></div>`;
    tickCountdown();
  }
  function tickCountdown() {
    const sel = countdownItems().find((c) => c.id === state.cdSelected);
    const box = $('#cdDigits'); if (!sel || !box) return;
    const target = sel.status === 'ongoing' ? sel.endD : sel.startD;
    let diff = Math.max(0, target - now());
    if (diff === 0 && sel.status !== 'past') { renderCountdown(); return; }
    const vals = { days: Math.floor(diff / 864e5), hours: Math.floor(diff / 36e5) % 24, mins: Math.floor(diff / 6e4) % 60, secs: Math.floor(diff / 1e3) % 60 };
    Object.entries(vals).forEach(([k, v]) => {
      const b = box.querySelector(`[data-k="${k}"]`); const t = k === 'days' ? String(v) : pad(v);
      if (b && b.textContent !== t) { b.textContent = t; b.classList.remove('tick'); void b.offsetWidth; b.classList.add('tick'); }
    });
  }
  function openAllMilestones() {
    const items = countdownItems('all');
    const level = (curSection() || {}).level;
    openModal({
      title: `${icon('calendar')} كل محطات العام الدراسي ${CFG.ACADEMIC_YEAR}`, size: 'md',
      body: `<ol class="timeline">${items.map((c) => `
        <li class="tl-${c.status} ${c.audience === 'all' || c.audience === level ? '' : 'other'}">
          <span class="tl-dot"></span>
          <div><b>${esc(c.title)}</b><small>${fmtRange(c.start, c.end)} · ${c.status === 'past' ? 'انتهت' : c.status === 'ongoing' ? 'جارية الآن' : relDay(c.startD, now())}</small>
          ${c.audience !== 'all' ? `<span class="badge">${{ secondary: 'المرحلة الثانوية', prep3: 'الثالث الإعدادي', transfer: 'صفوف النقل' }[c.audience] || ''}</span>` : ''}</div>
        </li>`).join('')}</ol>`
    });
  }

  /* ======================================================================
     5-d) رادار الضغط الدراسي
     ====================================================================== */
  function radarWeekStart() {
    const n = now();
    let ws = weekStart(n);
    if (n.getDay() > 4) ws = addDays(ws, 7); // في عطلة نهاية الأسبوع نعرض الأسبوع القادم
    return addDays(ws, state.radarWeek * 7);
  }
  function renderRadar() {
    const ws = radarWeekStart();
    $$('#radarWeek button').forEach((b) => b.classList.toggle('active', +b.dataset.week === state.radarWeek));
    const days = [0, 1, 2, 3, 4].map((i) => {
      const d = addDays(ws, i);
      const items = D.assessments.filter(forSection).filter((a) => sameDay(parseDate(a.date), d));
      const load = items.reduce((s, a) => s + (+a.weight || 1), 0);
      return { d, items, load, hol: holidayOn(d) };
    });
    const total = days.reduce((s, x) => s + x.load, 0);
    const levels = [
      { max: 2, name: 'هادئ', cls: 'ok', emoji: '', tip: 'أسبوع مريح — فرصة ممتازة للتقدم في المشاريع طويلة المدى.' },
      { max: 6, name: 'معتدل', cls: 'info', emoji: '', tip: 'وزّع مراجعتك على أيام الأسبوع، 30 دقيقة يومياً تكفي.' },
      { max: 10, name: 'مرتفع', cls: 'warn', emoji: '', tip: 'ابدأ التحضير مبكراً للأيام الثقيلة، ولا تترك شيئاً لليلة الأخيرة.' },
      { max: 99, name: 'ذروة', cls: 'danger', emoji: '', tip: 'أسبوع ذروة! استخدم وضع الإنقاذ وجلسات بومودورو، وخذ قسطاً كافياً من النوم.' }
    ];
    const lv = levels.find((l) => total <= l.max);
    const heaviest = days.slice().sort((a, b) => b.load - a.load)[0];
    const max = 6;
    // رسم رادار خماسي
    const cx = 110, cy = 110, R = 84;
    const pt = (i, r) => { const ang = (-90 - i * 72) * Math.PI / 180; return [cx + r * Math.cos(ang), cy + r * Math.sin(ang)]; };
    const rings = [0.33, 0.66, 1].map((f) => `<polygon points="${[0, 1, 2, 3, 4].map((i) => pt(i, R * f).join(',')).join(' ')}" class="rd-ring"/>`).join('');
    const axes = [0, 1, 2, 3, 4].map((i) => { const [x, y] = pt(i, R); return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" class="rd-axis"/>`; }).join('');
    const poly = days.map((x, i) => pt(i, Math.max(0.08, Math.min(1, x.load / max)) * R).join(',')).join(' ');
    const labels = days.map((x, i) => { const [lx, ly] = pt(i, R + 18); return `<text x="${lx}" y="${ly}" class="rd-lbl ${x.load >= 4 ? 'hot' : ''}">${DAY_NAMES[x.d.getDay()]}</text>`; }).join('');
    const dots = days.map((x, i) => { const [px, py] = pt(i, Math.max(0.08, Math.min(1, x.load / max)) * R); return x.load ? `<circle cx="${px}" cy="${py}" r="4.5" class="rd-dot"/>` : ''; }).join('');
    $('#radarBody').innerHTML = `
      <div class="radar-wrap">
        <svg viewBox="0 0 220 220" class="radar-svg lvl-${lv.cls}" role="img" aria-label="رادار كثافة التقييمات">
          ${rings}${axes}<polygon points="${poly}" class="rd-area"/>${dots}${labels}
        </svg>
        <div class="radar-info">
          <span class="radar-level badge ${lv.cls}">مستوى الضغط: ${lv.name}</span>
          <p class="radar-score"><b class="en">${total}</b> <small>نقطة ضغط · ${days.reduce((s, x) => s + x.items.length, 0)} تقييمات</small></p>
          <p class="muted radar-tip">${heaviest && heaviest.load ? `أثقل يوم: <b>${DAY_NAMES[heaviest.d.getDay()]}</b> (${heaviest.items.length} تقييمات). ` : ''}${lv.tip}</p>
        </div>
      </div>
      <div class="heat">
        ${days.map((x) => `<button class="heat-day ${x.hol ? 'hol' : ''}" data-heat="${toISODate(x.d)}" style="--h:${Math.min(1, x.load / max)}">
          <small>${DAY_NAMES[x.d.getDay()]}</small><b class="en">${x.d.getDate()}</b>
          <span class="heat-bar"><i></i></span>
          <span class="heat-items">${x.hol ? 'إجازة' : x.items.map((a) => mk(subj(a.subject))).join('') || '—'}</span>
        </button>`).join('')}
      </div>`;
  }
  function openDay(iso) {
    const d = parseDate(iso);
    const items = D.assessments.filter(forSection).filter((a) => a.date === iso);
    openModal({
      title: `${icon('calendar')} ${fmtFull(d)}`, size: 'sm',
      body: items.length ? `<ul class="due-list">${items.map((a) => { const s = subj(a.subject); return `<li data-assess="${a.id}"><span class="due-ico">${mk(s)}</span><div class="grow"><b>${esc(a.title)}</b><small>${esc(s.name)} · المعيار ${esc(a.criteria)} · وزن ${a.weight}</small></div></li>`; }).join('')}</ul>` : '<div class="empty">لا تقييمات في هذا اليوم</div>'
    });
  }

  /* ======================================================================
     5-e) مصطلح اليوم + حكمة اليوم
     ====================================================================== */
  function renderTerm() {
    const t = dailyPick(D.terms, now()); const el = $('#termCard');
    if (!t) { el.innerHTML = ''; return; }
    el.innerHTML = `
      <div class="card-head"><div class="card-title"><span class="title-ico">${icon('bulb')}</span> مصطلح IB اليوم</div><button class="icon-btn sm" id="nextTerm" title="مصطلح آخر">${icon('refresh')}</button></div>
      <div class="term">
        <p class="term-en en">${esc(t.en)}</p>
        <p class="term-ar">${esc(t.ar)}</p>
        <p class="term-def">${esc(t.def)}</p>
        ${t.example ? `<p class="term-ex">مثال: ${esc(t.example)}</p>` : ''}
      </div>`;
    let off = 0;
    $('#nextTerm').onclick = () => {
      off++; const n = dailyPick(D.terms, now(), off); const box = $('.term', el);
      box.classList.remove('swap'); void box.offsetWidth; box.classList.add('swap');
      box.innerHTML = `<p class="term-en en">${esc(n.en)}</p><p class="term-ar">${esc(n.ar)}</p><p class="term-def">${esc(n.def)}</p>${n.example ? `<p class="term-ex">مثال: ${esc(n.example)}</p>` : ''}`;
    };
  }
  function renderWisdomSpot() {
    const w = dailyPick(D.wisdom, now(), 3); const el = $('#wisdomSpot');
    if (!w) { el.innerHTML = ''; return; }
    const s = subj(w.subject);
    el.innerHTML = `
      <div class="card-head"><div class="card-title"><span class="title-ico">${icon('bulb')}</span> خطأ اليوم من بنك الأبطال</div><a href="#tools/wisdom" class="card-link inline">الكل ${icon('chevL')}</a></div>
      <div class="ws-flow">
        <div class="ws-bad"><small>الخطأ · ${mk(s)} ${esc(s.name)} · <span class="crit crit-${w.criterion}">${w.criterion}</span></small><p>${esc(w.mistake)}</p></div>
        <div class="ws-arrow"><span class="en">${w.from}</span>${icon('chevL')}<span class="en">${w.to}</span></div>
        <div class="ws-good"><small>التصحيح</small><p>${esc(w.fix)}</p></div>
      </div>`;
  }

  /* ======================================================================
     6) الجدول الذكي
     ====================================================================== */
  function renderTimetable() {
    const n = now(); const today = n.getDay(); const mins = n.getHours() * 60 + n.getMinutes();
    const isSchoolToday = today <= 4 && !holidayOn(startOfDay(n));
    const cps = classPeriods();
    const sec = curSection();
    $('#ttSub').textContent = `${sec.myp} · ${sec.name} · ${sec.homeroom || ''}`;
    $('#ttSections').innerHTML = D.sections.map((s) => `<button class="chip ${s.id === state.section ? 'active' : ''}" data-section="${s.id}">${esc(s.myp)} · ${esc(s.id)}</button>`).join('');
    $('#ttSubjects').innerHTML = `<button class="chip ${state.ttHidden.size ? '' : 'active'}" data-ttall>الكل</button>` + D.subjects.map((s) => `
      <button class="chip ${state.ttHidden.has(s.id) ? 'off' : ''}" data-ttsub="${s.id}">${mk(s)} ${esc(s.name)}</button>`).join('');

    const cur = isSchoolToday ? D.periods.find((p) => mins >= toMin(p.start) && mins < toMin(p.end)) : null;
    const nextP = isSchoolToday ? D.periods.find((p) => p.kind === 'class' && toMin(p.start) >= (cur ? toMin(cur.end) : mins)) : null;

    // شبكة سطح المكتب
    let g = `<div class="tt-h tt-corner">الحصة</div>` + [0, 1, 2, 3, 4].map((d) => `<div class="tt-h ${isSchoolToday && d === today ? 'today' : ''}">${DAY_NAMES[d]}${isSchoolToday && d === today ? '<span class="today-tag">اليوم</span>' : ''}</div>`).join('');
    D.periods.forEach((p) => {
      if (p.kind !== 'class') {
        g += `<div class="tt-break ${cur === p ? 'now' : ''}"><span>${icon(p.kind === 'break' ? 'coffee' : 'bell')} ${esc(p.label)}</span><small class="en">${p.start} – ${p.end}</small></div>`;
        return;
      }
      const idx = cps.indexOf(p);
      g += `<div class="tt-p"><b>${esc(p.label)}</b><small class="en">${p.start} – ${p.end}</small></div>`;
      [0, 1, 2, 3, 4].forEach((d) => {
        const sl = slot(state.section, d, idx);
        const isNow = isSchoolToday && d === today && cur === p;
        const isNext = isSchoolToday && d === today && nextP === p && !isNow;
        const hidden = sl && state.ttHidden.has(sl.subject);
        g += sl ? `<button class="tt-cell ${isSchoolToday && d === today ? 'today' : ''} ${isNow ? 'now' : ''} ${isNext ? 'next' : ''} ${hidden ? 'dim' : ''}" style="--c:${sl.s.color}" data-cell="${d}-${idx}">
            <span class="tt-ico">${mk(sl.s)}</span><b>${esc(sl.s.name)}</b><small>${esc(sl.room)}</small>
            ${isNow ? '<span class="tt-flag">الآن</span>' : isNext ? '<span class="tt-flag nx">التالية</span>' : ''}
          </button>` : `<div class="tt-cell empty-cell">—</div>`;
      });
    });
    $('#ttGrid').innerHTML = g;

    // عرض الجوال (يوم واحد)
    if (state.ttDay === null) state.ttDay = isSchoolToday ? today : (nextSchoolDay(n) || n).getDay() % 5;
    $('#ttDayTabs').innerHTML = [0, 1, 2, 3, 4].map((d) => `<button data-ttday="${d}" class="${d === state.ttDay ? 'active' : ''}">${DAY_NAMES[d].replace('ال', '')}${isSchoolToday && d === today ? ' •' : ''}</button>`).join('');
    $('#ttDayList').innerHTML = D.periods.map((p) => {
      if (p.kind !== 'class') return `<div class="tdl-break">${icon(p.kind === 'break' ? 'coffee' : 'bell')} ${esc(p.label)} <small class="en">${p.start}</small></div>`;
      const idx = cps.indexOf(p); const sl = slot(state.section, state.ttDay, idx);
      const isNow = isSchoolToday && state.ttDay === today && cur === p;
      const isNext = isSchoolToday && state.ttDay === today && nextP === p && !isNow;
      if (!sl) return '';
      return `<button class="tdl-row ${isNow ? 'now' : ''} ${isNext ? 'next' : ''} ${state.ttHidden.has(sl.subject) ? 'dim' : ''}" style="--c:${sl.s.color}" data-cell="${state.ttDay}-${idx}">
        <span class="tdl-time en">${p.start}<small>${p.end}</small></span>
        <span class="tdl-ico">${mk(sl.s)}</span>
        <span class="grow"><b>${esc(sl.s.name)}</b><small>${esc(sl.teacher)} · ${esc(sl.room)}</small></span>
        ${isNow ? '<span class="tt-flag">الآن</span>' : isNext ? '<span class="tt-flag nx">التالية</span>' : ''}
      </button>`;
    }).join('');
  }
  function openCell(key) {
    const [d, idx] = key.split('-').map(Number);
    const sl = slot(state.section, d, idx); if (!sl) return;
    const p = classPeriods()[idx];
    const files = D.files.filter((f) => f.subject === sl.subject);
    const next = D.assessments.filter(forSection).filter((a) => a.subject === sl.subject && daysBetween(now(), parseDate(a.date)) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0];
    openModal({
      title: `${mk(sl.s)} ${esc(sl.s.name)} <small class="muted en">${esc(sl.s.en || '')}</small>`, size: 'sm',
      body: `
        <div class="assess-meta">
          <div><small>الموعد</small><b>${DAY_NAMES[d]} · ${esc(p.label)}</b><span class="muted en">${p.start} – ${p.end}</span></div>
          <div><small>المعلم</small><b>${esc(sl.teacher)}</b></div>
          <div><small>المكان</small><b>${esc(sl.room)}</b></div>
        </div>
        ${next ? `<div class="kv tip" data-assess="${next.id}" style="cursor:pointer"><span>أقرب تقييم</span><p>${esc(next.title)} — ${relDay(next.date, now())}</p></div>` : ''}
        <p class="muted" style="margin-top:12px">${files.length} ملفات في الخزنة لهذه المادة.</p>`,
      footer: `<a class="btn btn-primary" href="#vault/${sl.subject}" data-close>${icon('folder')} فتح ملفات المادة</a>`
    });
  }

  /* ======================================================================
     7) خزنة الملفات + المعاينة السريعة
     ====================================================================== */
  const TYPE_META = { 'ملخص': ['file', 'var(--muted)'], 'ورقة عمل': ['edit', 'var(--muted)'], 'نموذج حل': ['check', 'var(--muted)'], 'مراجعة': ['refresh', 'var(--muted)'] };
  function vaultFiltered() {
    const v = state.vault; const q = v.q.trim().toLowerCase();
    return D.files.filter((f) => {
      if (v.subject !== 'all' && f.subject !== v.subject) return false;
      if (v.criterion !== 'all' && f.criterion !== v.criterion) return false;
      if (v.type !== 'all' && f.type !== v.type) return false;
      if (v.tags.size && ![...v.tags].every((t) => (f.tags || []).includes(t))) return false;
      if (q) {
        const hay = [f.title, f.unit, f.type, subj(f.subject).name, subj(f.subject).en, (f.tags || []).join(' '), f.content, 'criterion ' + f.criterion, 'معيار' + f.criterion].join(' ').toLowerCase();
        return q.split(/\s+/).every((w) => hay.includes(w));
      }
      return true;
    }).sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }
  function highlight(text, q) {
    const safe = esc(text); if (!q) return safe;
    const words = q.trim().split(/\s+/).filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    return words.length ? safe.replace(new RegExp(`(${words.join('|')})`, 'gi'), '<mark>$1</mark>') : safe;
  }
  function fileCard(f) {
    const s = subj(f.subject); const [emo, col] = TYPE_META[f.type] || ['file', 'var(--muted)'];
    const q = state.vault.q;
    let snippet = '';
    if (q && f.content) {
      const i = f.content.toLowerCase().indexOf(q.trim().toLowerCase().split(/\s+/)[0]);
      if (i >= 0) snippet = `<p class="fc-snip">…${highlight(f.content.slice(Math.max(0, i - 40), i + 80).replace(/[#>*=-]/g, ' '), q)}…</p>`;
    }
    return `
      <article class="file-card" style="--c:${s.color};--t:${col}">
        <button class="fc-main" data-preview="${f.id}">
          <span class="fc-type"><span>${icon(emo)}</span><small>${esc(f.type)}</small></span>
          <span class="grow">
            <b class="fc-title">${highlight(f.title, q)}</b>
            <small class="fc-meta">${mk(s)} ${esc(s.name)} · ${esc(f.unit)}</small>
            ${snippet}
          </span>
        </button>
        <div class="fc-foot">
          <span class="crit crit-${f.criterion}" title="${esc((s.criteria || {})[f.criterion] || '')}">${f.criterion}</span>
          ${(f.tags || []).map((t) => `<span class="badge">${esc(t)}</span>`).join('')}
          <span class="spacer"></span>
          <small class="muted">${f.date ? fmtShort(f.date) : ''}</small>
          <button class="icon-btn sm" data-preview="${f.id}" title="معاينة سريعة">${icon('eye')}</button>
        </div>
      </article>`;
  }
  function renderVault() {
    const v = state.vault;
    $('#vaultSubject').innerHTML = subjectOptions(v.subject);
    $('#vaultCriterion').value = v.criterion; $('#vaultType').value = v.type;
    if ($('#vaultSearch').value !== v.q) $('#vaultSearch').value = v.q;
    $$('#vaultMode button').forEach((b) => b.classList.toggle('active', b.dataset.mode === v.mode));
    const allTags = [...new Set(D.files.flatMap((f) => f.tags || []))];
    $('#vaultTags').innerHTML = allTags.map((t) => `<button class="chip ${v.tags.has(t) ? 'active' : ''}" data-tag="${esc(t)}"># ${esc(t)}</button>`).join('');

    const filtering = v.q || v.criterion !== 'all' || v.type !== 'all' || v.tags.size;
    const body = $('#vaultBody'); const crumbs = $('#vaultCrumbs');

    if (v.mode === 'list' || filtering) {
      const res = vaultFiltered();
      crumbs.innerHTML = `<span class="crumb-info">${icon('filter')} ${res.length} نتيجة${filtering ? ' <button class="btn btn-ghost btn-sm" data-vclear>مسح الفلاتر</button>' : ''}</span>`;
      body.innerHTML = res.length ? `<div class="file-grid">${res.map(fileCard).join('')}</div>` : `<div class="card empty">لا نتائج مطابقة. جرّب كلمات أخرى أو امسح الفلاتر.</div>`;
      return;
    }

    // وضع المجلدات الهرمي: المادة ← الوحدة ← المعيار ← النوع
    const [ps, pu, pc, pt] = v.path;
    const labels = [];
    if (ps) labels.push(subj(ps).name);
    if (pu) labels.push(pu);
    if (pc) labels.push('المعيار' + pc);
    if (pt) labels.push(pt);
    crumbs.innerHTML = `<button class="crumb" data-depth="0">${icon('home')} الخزنة</button>` + labels.map((l, i) => `${icon('chevL', 'crumb-sep')}<button class="crumb ${i === labels.length - 1 ? 'cur' : ''}" data-depth="${i + 1}">${esc(l)}</button>`).join('');

    const inPath = D.files.filter((f) => (!ps || f.subject === ps) && (!pu || f.unit === pu) && (!pc || f.criterion === pc) && (!pt || f.type === pt));
    let html = '';
    if (!ps) {
      html = `<div class="folder-grid">${D.subjects.map((s) => { const c = D.files.filter((f) => f.subject === s.id).length; return `
        <button class="folder subj-folder" data-into="${s.id}" style="--c:${s.color}">
          <span class="folder-ico">${mk(s)}</span><b>${esc(s.name)}</b><small class="en">${esc(s.en || '')}</small>
          <span class="folder-count">${c} ملف</span>
        </button>`; }).join('')}</div>`;
    } else if (!pu) {
      const units = [...new Set(inPath.map((f) => f.unit))];
      html = units.length ? `<div class="folder-grid">${units.map((u) => `<button class="folder" data-into="${esc(u)}" style="--c:${subj(ps).color}"><span class="folder-ico">${icon('folder')}</span><b>${esc(u)}</b><span class="folder-count">${inPath.filter((f) => f.unit === u).length} ملف</span></button>`).join('')}</div>` : '<div class="card empty">لا ملفات لهذه المادة بعد.</div>';
    } else if (!pc) {
      const s = subj(ps);
      html = `<div class="folder-grid">${IB.criteria.map((c) => { const n = inPath.filter((f) => f.criterion === c).length; return `<button class="folder crit-folder ${n ? '' : 'empty-f'}" data-into="${c}" ${n ? '' : 'disabled'}><span class="crit crit-${c} big">${c}</span><b>${esc((s.criteria || {})[c] || 'المعيار' + c)}</b><span class="folder-count">${n} ملف</span></button>`; }).join('')}</div>`;
    } else if (!pt) {
      const types = Object.keys(TYPE_META);
      html = `<div class="folder-grid">${types.map((t) => { const n = inPath.filter((f) => f.type === t).length; const [e, col] = TYPE_META[t]; return `<button class="folder ${n ? '' : 'empty-f'}" data-into="${t}" ${n ? '' : 'disabled'} style="--c:${col}"><span class="folder-ico">${icon(e)}</span><b>${t}</b><span class="folder-count">${n} ملف</span></button>`; }).join('')}</div>
        <h4 class="mini-title" style="margin:22px 4px 12px">كل ملفات المعيار ${pc}</h4><div class="file-grid">${inPath.map(fileCard).join('')}</div>`;
    } else {
      html = inPath.length ? `<div class="file-grid">${inPath.map(fileCard).join('')}</div>` : '<div class="card empty">لا ملفات.</div>';
    }
    body.innerHTML = html;
  }

  function openPreview(id) {
    const f = Store.file(id); if (!f) return;
    const s = subj(f.subject);
    Passport.award('files', 3);
    const isEmbeddable = f.url && /^https?:\/\//.test(f.url);
    // نوع المعاينة: صورة مباشرة، ملفات Office عبر عارض مايكروسوفت، وغيرها (PDF / Google Drive) في إطار
    const path = isEmbeddable ? f.url.split('?')[0].toLowerCase() : '';
    const isImage = /\.(png|jpe?g|webp|gif|svg)$/.test(path);
    const isOffice = /\.(docx?|pptx?|xlsx?)$/.test(path);
    const embedUrl = !isEmbeddable ? '' : isOffice ? 'https://view.officeapps.live.com/op/embed.aspx?src=' + encodeURIComponent(f.url) : f.url.replace(/\/view(\?.*)?$/, '/preview');
    const m = openModal({
      title: `<span class="fc-type mini" style="--t:${(TYPE_META[f.type] || [])[1]}">${icon((TYPE_META[f.type] || ['file'])[0])}</span> ${esc(f.title)}`, size: 'lg', cls: 'preview-modal',
      body: `
        <div class="pv-meta">
          <span class="badge">${mk(s)} ${esc(s.name)}</span>
          <span class="badge">${esc(f.unit)}</span>
          <span class="badge"><span class="crit crit-${f.criterion}" style="width:18px;height:18px;font-size:.7rem">${f.criterion}</span> ${esc((s.criteria || {})[f.criterion] || '')}</span>
          <span class="badge">${esc(f.type)}</span>
          ${(f.tags || []).map((t) => `<span class="badge accent"># ${esc(t)}</span>`).join('')}
        </div>
        ${isImage ? `<div class="pv-frame pv-img"><img src="${esc(f.url)}" alt="${esc(f.title)}"></div>` : isEmbeddable ? `<div class="pv-frame"><iframe src="${esc(embedUrl)}" loading="lazy" title="${esc(f.title)}" allow="autoplay"></iframe></div>` : ''}
        ${f.content ? `<div class="prose pv-doc" id="pvDoc">${md(f.content)}</div>` : ''}
        ${!f.content && !isEmbeddable ? '<div class="empty">لا يوجد محتوى للمعاينة.</div>' : ''}`,
      footer: `
        ${f.url ? `<a class="btn btn-primary" href="${esc(f.url)}" target="_blank" rel="noopener">${icon('external')} فتح الملف الأصلي</a>` : ''}
        ${Store.downloadUrl(f.url) ? `<a class="btn btn-ghost" href="${esc(Store.downloadUrl(f.url))}" rel="noopener">${icon('download')} تحميل</a>` : ''}
        ${f.content ? `<button class="btn btn-ghost" data-print>${icon('printer')} طباعة A4</button>` : ''}
        <button class="btn btn-ghost" data-copylink>${icon('link')} نسخ الرابط</button>`
    });
    const pr = m.el.querySelector('[data-print]');
    pr && pr.addEventListener('click', () => printDoc(f));
    m.el.querySelector('[data-copylink]').addEventListener('click', () => copyText(f.url || location.href.split('#')[0] + '#vault').then(() => toast('تم نسخ الرابط')));
  }
  function printDoc(f) {
    const s = subj(f.subject);
    const w = window.open('', '_blank');
    if (!w) { toast('اسمح بالنوافذ المنبثقة للطباعة', 'err'); return; }
    w.document.write(`<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${esc(f.title)}</title>
      <style>@page{size:A4;margin:18mm}body{font-family:'IBM Plex Sans Arabic',Tahoma,sans-serif;line-height:1.9;color:#111}
      header{border-bottom:3px solid ${s.color};padding-bottom:8px;margin-bottom:16px}h1{font-size:20px;margin:0}small{color:#555}
      h3{font-size:18px}h4{font-size:15px;color:${s.color};margin:16px 0 6px}blockquote{border-right:4px solid ${s.color};background:#f5f5f8;margin:10px 0;padding:8px 12px}
      mark{background:#fde68a}footer{margin-top:24px;font-size:11px;color:#777;border-top:1px solid #ddd;padding-top:6px}</style></head>
      <body><header><h1>${esc(f.title)}</h1><small>${esc(s.name)} · ${esc(f.unit)} · المعيار ${f.criterion} · ${esc(f.type)}</small></header>${md(f.content)}
      <footer>${esc(CFG.SITE_NAME)} — ${esc(CFG.SCHOOL_NAME)}</footer><script>window.onload=()=>{window.print()}<\/script></body></html>`);
    w.document.close();
  }

  /* ======================================================================
     8) الأنشطة والفعاليات + جدار الإنجازات
     ====================================================================== */
  function eventStatus(e) {
    const n = now(); const s = parseDate(e.date); const en = parseDate(e.endDate || e.date, true);
    if (e.status === 'cancelled') return ['أُلغيت', 'danger'];
    if (e.status === 'postponed') return ['مؤجلة', 'warn'];
    if (n > en) return ['انتهت', ''];
    if (n >= s) return ['جارية الآن', 'warn'];
    if (e.status === 'registration') return ['التسجيل مفتوح', 'ok'];
    if (e.status === 'full') return ['اكتمل العدد', 'danger'];
    return ['قادمة', 'info'];
  }
  function evCard(e) {
    const d = parseDate(e.date); const [st, sc] = eventStatus(e);
    const interested = readLS(LS.interested, []).includes(e.id);
    return `
      <article class="ev-card" style="--c:${e.color || '#7c5cff'}">
        <div class="ev-date"><b class="en">${d.getDate()}</b><small>${fmtDate(d, { month: 'short' })}</small></div>
        <div class="grow">
          <div class="row wrap"><span class="badge ${sc}">${st}</span><span class="badge">${esc(e.category)}</span><small class="muted">${relDay(d, now())}</small></div>
          <h4>${esc(e.title)}</h4>
          <p class="muted">${esc(e.description)}</p>
          <div class="row wrap ev-meta">
            ${e.location ? `<span>${icon('pin')} ${esc(e.location)}</span>` : ''}
            ${e.time ? `<span>${icon('clock')} ${fmtTime(e.time)}</span>` : ''}
            ${e.endDate ? `<span>${icon('calendar')} حتى ${fmtShort(e.endDate)}</span>` : ''}
            ${e.seats ? `<span>${icon('users')} ${e.seats} مقعد</span>` : ''}
          </div>
          <div class="row wrap ev-actions">
            <button class="btn btn-sm ${interested ? 'btn-primary' : 'btn-ghost'}" data-interest="${e.id}">${interested ? '★ مهتم' : '☆ أنا مهتم'}</button>
            <button class="btn btn-sm btn-ghost" data-ics="${e.id}">${icon('download')} أضف لتقويمي</button>
          </div>
        </div>
      </article>`;
  }
  function renderEvents() {
    const cats = ['all', ...new Set(D.events.map((e) => e.category))];
    $('#evCats').innerHTML = cats.map((c) => `<button class="chip ${state.evCat === c ? 'active' : ''}" data-evcat="${esc(c)}">${c === 'all' ? 'الكل' : esc(c)}</button>`).join('');
    const list = D.events.filter((e) => state.evCat === 'all' || e.category === state.evCat).sort((a, b) => a.date.localeCompare(b.date));
    const n = now();
    const upcoming = list.filter((e) => parseDate(e.endDate || e.date, true) >= n);
    const past = list.filter((e) => parseDate(e.endDate || e.date, true) < n).reverse();
    $('#evList').innerHTML = upcoming.map(evCard).join('') || '<div class="empty">لا فعاليات قادمة في هذا التصنيف.</div>';
    $('#evPast').innerHTML = past.map(evCard).join('') || '<p class="muted" style="padding:8px">لا توجد.</p>';
    $('#achGrid').innerHTML = D.achievements.map((a, i) => `
      <button class="ach ${i % 5 === 0 ? 'wide' : ''}" data-ach="${i}" style="--c:${a.color || '#7c5cff'}">
        ${a.image ? `<img src="${esc(a.image)}" alt="" loading="lazy">` : `<span class="ach-emoji">${icon('trophy')}</span>`}
        <span class="ach-over"><span class="badge">${esc(a.category)}</span><b>${esc(a.title)}</b><small>${esc(a.students)}</small></span>
      </button>`).join('') || '<div class="card empty">لا إنجازات بعد.</div>';
  }
  function downloadICS(id) {
    const e = D.events.find((x) => x.id === id); if (!e) return;
    const d = e.date.replace(/-/g, '');
    const end = toISODate(addDays(parseDate(e.endDate || e.date), 1)).replace(/-/g, '');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mithaq MYP//AR', 'BEGIN:VEVENT', `UID:${e.id}@mithaq-myp`, `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').split('.')[0]}Z`,
      e.time ? `DTSTART:${d}T${e.time.replace(':', '')}00` : `DTSTART;VALUE=DATE:${d}`,
      e.time ? `DURATION:PT2H` : `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${e.title}`, `LOCATION:${e.location || ''}`, `DESCRIPTION:${(e.description || '').replace(/\n/g, ' ')}`, 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    MYP.download(`${e.id}.ics`, ics, 'text/calendar');
    toast('تم تنزيل ملف التقويم ✓');
  }
  function openAchievement(i) {
    const list = D.achievements;
    const render = (m, k) => {
      const a = list[k];
      m.body.innerHTML = `
        <div class="ach-full" style="--c:${a.color || '#7c5cff'}">${a.image ? `<img src="${esc(a.image)}" alt="${esc(a.title)}">` : `<span>${icon('trophy')}</span>`}</div>
        <div class="row wrap" style="margin:16px 0 8px"><span class="badge accent">${esc(a.category)}</span><small class="muted">${a.date ? fmtFull(parseDate(a.date)) : ''}</small></div>
        <h3>${esc(a.title)}</h3><p style="margin:6px 0 10px"><b>${esc(a.students)}</b></p><p class="muted">${esc(a.description)}</p>
        <div class="row" style="margin-top:18px"><button class="btn btn-ghost btn-sm" data-ak="${(k - 1 + list.length) % list.length}">${icon('chevR')} السابق</button><span class="spacer"></span><small class="muted en">${k + 1} / ${list.length}</small><span class="spacer"></span><button class="btn btn-ghost btn-sm" data-ak="${(k + 1) % list.length}">التالي ${icon('chevL')}</button></div>`;
    };
    const m = openModal({ title: `${icon('trophy')} جدار الإنجازات`, size: 'md' });
    render(m, i);
    m.el.addEventListener('click', (e) => { const b = e.target.closest('[data-ak]'); if (b) render(m, +b.dataset.ak); });
  }

  /* ======================================================================
     9) أدوات IB الذكية
     ====================================================================== */
  function renderTools() {
    $$('#toolTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tool === state.tool));
    const body = $('#toolBody');
    body.classList.remove('enter'); void body.offsetWidth; body.classList.add('enter');
    if (state.tool === 'calc') renderCalc(body);
    else if (state.tool === 'inquiry') renderInquiry(body);
    else if (state.tool === 'wisdom') renderWisdomWall(body);
    else renderSOSLauncher(body);
  }

  /* ---------- 9-a) حاسبة معايير IB ---------- */
  function renderCalc(body) {
    const c = state.calc; const s = subj(c.subject);
    body.innerHTML = `
      <div class="calc-layout">
        <div class="card">
          <div class="card-head"><div class="card-title"><span class="title-ico">${icon('calc')}</span> حاسبة معايير IB</div>
            <select class="select" id="calcSubject" style="max-width:240px">${subjectOptions(c.subject, false)}</select></div>
          <p class="muted" style="margin-bottom:16px">حرّك المؤشر أو اضغط على الرقم لإدخال مستواك في كل معيار (0–8).</p>
          <div class="calc-rows">
            ${IB.criteria.map((k) => `
              <div class="calc-row">
                <div class="calc-label"><span class="crit crit-${k}">${k}</span><div><b>${esc((s.criteria || {})[k] || 'المعيار' + k)}</b><small class="muted" data-band="${k}">${IB.bandFor(c.scores[k])}</small></div></div>
                <div class="calc-input">
                  <input type="range" min="0" max="8" step="1" value="${c.scores[k]}" data-crit="${k}" aria-label="المعيار ${k}">
                  <div class="calc-pills">${[0, 1, 2, 3, 4, 5, 6, 7, 8].map((v) => `<button class="${v === c.scores[k] ? 'on' : ''}" data-set="${k}:${v}">${v}</button>`).join('')}</div>
                </div>
              </div>`).join('')}
          </div>
          <div class="row" style="margin-top:14px"><button class="btn btn-ghost btn-sm" id="calcReset">${icon('reset')} تصفير</button><span class="spacer"></span><button class="btn btn-soft btn-sm" id="calcCopy">${icon('copy')} نسخ النتيجة</button></div>
        </div>
        <div class="card calc-result" id="calcResult"></div>
      </div>
      <div class="card" style="margin-top:18px">
        <div class="card-title" style="margin-bottom:12px">${icon('layers')} جدول حدود الدرجات (MYP Grade Boundaries)</div>
        <div class="bounds">${IB.boundaries.map((b) => `<div class="bound" data-g="${b.grade}"><b class="en">${b.grade}</b><small class="en">${b.min}–${b.max}</small><span>${b.label}</span></div>`).join('')}</div>
      </div>`;
    updateCalc();
  }
  let calcAwarded = false;
  function updateCalc() {
    const c = state.calc; const total = Object.values(c.scores).reduce((a, b) => a + b, 0);
    const g = IB.gradeFor(total);
    const next = IB.boundaries.find((b) => b.grade === g.grade + 1);
    const need = next ? next.min - total : 0;
    const pct = (total / 32) * 100;
    const R = 70, C = 2 * Math.PI * R;
    $('#calcResult').innerHTML = `
      <div class="ring-wrap">
        <svg viewBox="0 0 180 180" class="ring"><circle cx="90" cy="90" r="${R}" class="ring-bg"/><circle cx="90" cy="90" r="${R}" class="ring-fg g${g.grade}" stroke-dasharray="${C}" stroke-dashoffset="${C - (C * pct) / 100}"/></svg>
        <div class="ring-center"><small>الدرجة النهائية</small><b class="grade en g${g.grade}">${g.grade || '—'}</b><small class="en">${total} / 32</small></div>
      </div>
      <h3 class="grade-label">${g.label}</h3>
      <p class="muted grade-desc">${g.desc}</p>
      ${next && total > 0 ? `<div class="kv tip"><span>الخطوة التالية</span><p>تحتاج <b>${need}</b> ${need === 1 ? 'نقطة' : 'نقاط'} إضافية فقط للوصول إلى الدرجة <b>${next.grade}</b>. ركّز على أضعف معيار لديك: <b>${weakest()}</b>.</p></div>` : ''}
      ${g.grade === 7 ? '<div class="kv tip"><span>رائع</span><p>أنت في أعلى مستوى! حافظ على الاستمرارية والتأمل في عملك.</p></div>' : ''}`;
    $$('.bound').forEach((b) => b.classList.toggle('on', +b.dataset.g === g.grade));
    IB.criteria.forEach((k) => { const el = $(`[data-band="${k}"]`); if (el) el.textContent = IB.bandFor(c.scores[k]); });
    if (total > 0 && !calcAwarded) { calcAwarded = true; Passport.award('calc', 4); }
  }
  function weakest() {
    const c = state.calc; const s = subj(c.subject);
    const k = IB.criteria.slice().sort((a, b) => c.scores[a] - c.scores[b])[0];
    return `${k} — ${(s.criteria || {})[k] || ''}`;
  }

  /* ---------- 9-b) مولّد أسئلة الاستقصاء ---------- */
  const GC_PHRASE = { identities: 'هويتنا وعلاقاتنا الإنسانية', orientation: 'رحلتنا عبر الزمان والمكان', expression: 'طرق التعبير الإبداعي والثقافي', innovation: 'التقدم العلمي والتقني', globalization: 'الاستدامة وترابط العالم', fairness: 'العدالة وتكافؤ الفرص' };
  const GC_Q = {
    identities: { f: 'كيف يظهر «{t}» في حياتنا اليومية وعلاقاتنا بالآخرين؟', c: 'كيف يشكّل «{t}» هوية الفرد والمجتمع؟', d: 'هل يشكّل «{t}» هويتنا، أم نحن من نشكّله؟' },
    orientation: { f: 'كيف انتشر «{t}» أو تطوّر عبر الأماكن والأزمنة؟', c: 'كيف يساعدنا فهم الماضي في تفسير «{t}» اليوم؟', d: 'هل كان «{t}» سيتطور بالطريقة نفسها في مكان آخر من العالم؟' },
    expression: { f: 'ما الأشكال التي يُعبَّر بها عن «{t}» في الفنون والأدب؟', c: 'كيف يعبّر الناس عن ثقافتهم وقيمهم من خلال «{t}»؟', d: 'هل يمكن الحكم على «{t}» بمعايير جمالية عالمية واحدة؟' },
    innovation: { f: 'ما الأدوات أو التقنيات المرتبطة بـ«{t}»؟', c: 'كيف غيّرت الابتكارات العلمية طريقة فهمنا لـ«{t}»؟', d: 'هل يجب أن تكون هناك حدود أخلاقية للابتكار في مجال «{t}»؟' },
    globalization: { f: 'ما أثر «{t}» على الموارد والبيئة في البحرين والعالم؟', c: 'كيف يربط «{t}» بين المجتمعات المحلية والعالمية؟', d: 'هل يمكن أن يكون «{t}» مستداماً دون التضحية بالنمو الاقتصادي؟' },
    fairness: { f: 'من المستفيد من «{t}» ومن المتضرر منه؟', c: 'كيف يؤثر «{t}» في تكافؤ الفرص بين الناس؟', d: 'هل يحصل الجميع على فرص متساوية فيما يخص «{t}»؟ ومن المسؤول؟' }
  };
  const Q_BANK = {
    f: ['ما المقصود بـ«{t}»، وما خصائصه الأساسية؟', 'ما العناصر أو الأجزاء التي يتكوّن منها «{t}»؟', 'كيف يعمل «{t}» أو يحدث خطوة بخطوة؟', 'ما أمثلة «{t}» في مملكة البحرين أو منطقة الخليج؟', 'متى بدأ الاهتمام بـ«{t}»، وما أبرز مراحل تطوّره؟', 'ما المصطلحات الأساسية التي يجب معرفتها لفهم «{t}»؟'],
    c: ['كيف يساعدنا مفهوم «{c}» على فهم «{t}» بعمق أكبر؟', 'لماذا يختلف تأثير «{t}» من مجتمع لآخر؟', 'كيف تتغيّر نظرتنا إلى «{t}» عبر الزمن؟', 'ما العلاقة بين «{t}» و{g}؟', 'كيف يكشف «{t}» عن أنماط أو أنظمة أكبر في عالمنا؟', 'كيف يمكن نقل ما نتعلمه عن «{t}» إلى مواقف جديدة؟'],
    d: ['إلى أي مدى يُعد «{t}» مفيداً للمجتمع أكثر من كونه ضاراً؟', 'هل يجب أن تتدخل الحكومات في تنظيم «{t}»؟', 'هل تفوق فوائد «{t}» تكاليفه على المدى البعيد؟', 'من يتحمل المسؤولية الأكبر تجاه «{t}»: الفرد أم المجتمع؟', 'هل سيبقى «{t}» مهماً بعد عشرين عاماً؟ لماذا؟', 'هل من العدل أن يكون الوصول إلى «{t}» غير متساوٍ بين الناس؟']
  };
  const LP_REASON = {
    'باحث': 'اطرح أسئلة جديدة حول «{t}» وابحث في أكثر من مصدر موثوق.',
    'مطّلع': 'اربط «{t}» بمعرفتك من مواد أخرى وبقضايا محلية وعالمية.',
    'مفكّر': 'حلّل الأدلة المتعلقة بـ«{t}» قبل الوصول لاستنتاج.',
    'متواصل': 'اعرض نتائجك حول «{t}» بأكثر من طريقة: نص، رسم، عرض.',
    'مبدئي': 'وثّق مصادرك بأمانة واحترم الملكية الفكرية أثناء بحثك في «{t}».',
    'منفتح': 'استكشف وجهات نظر مختلفة حول «{t}» حتى لو خالفت رأيك.',
    'راعٍ': 'فكّر كيف يمكن أن يخدم فهمك لـ«{t}» مجتمعك.',
    'مقدام': 'جرّب طريقة غير مألوفة لاستقصاء «{t}» ولا تخشَ الخطأ.',
    'متوازن': 'نظّم وقتك في مشروع «{t}» بين البحث والإنتاج والراحة.',
    'متأمّل': 'دوّن ما تعلمته عن «{t}» وما ستفعله بشكل مختلف لاحقاً.'
  };
  function detectGC(topic) {
    const t = topic.toLowerCase();
    const map = [
      ['innovation', /طاق|تقن|تكنولوج|علم|روبوت|ذكاء|اصطناع|كهرب|حاسوب|برمج|اختراع|فضاء|دواء|طب/],
      ['globalization', /بيئ|ماء|مياه|تلوث|استدام|مناخ|نفاي|تدوير|اقتصاد|تجار|عولم|طاقة شمس/],
      ['orientation', /تاريخ|حضار|دلمون|هجر|خريط|استكشاف|قديم|آثار|رحل|جغراف/],
      ['expression', /فن|شعر|قص|رواي|موسيق|ثقاف|أدب|رسم|مسرح|زخرف|تراث/],
      ['fairness', /عدل|عدال|فقر|حقوق|مساوا|تنمي|تعليم|صح|لاجئ|تمييز/],
      ['identities', /هوي|أسر|صداق|مراهق|نفس|علاق|شخص|انتماء|مجتمع/]
    ];
    const hit = map.find(([, re]) => re.test(t));
    return hit ? hit[0] : 'identities';
  }
  function renderInquiry(body) {
    body.innerHTML = `
      <div class="card inq-card">
        <div class="card-head"><div class="card-title"><span class="title-ico">${icon('search')}</span> مولّد أسئلة الاستقصاء</div><span class="badge accent">Inquiry Question Generator</span></div>
        <div class="inq-form">
          <div class="field grow"><label for="inqTopic">عنوان الدرس أو فكرة المشروع</label>
            <input class="input input-lg" id="inqTopic" placeholder="مثال: الطاقة الشمسية، حضارة دلمون، التنمر الإلكتروني…" value="${esc(state.inqTopic || '')}"></div>
          <div class="field"><label for="inqGC">السياق العالمي</label>
            <select class="select" id="inqGC"><option value="auto">اكتشاف تلقائي</option>${IB.globalContexts.map((g) => `<option value="${g.id}" ${state.inqGC === g.id ? 'selected' : ''}>${g.ar}</option>`).join('')}</select></div>
          <div class="field"><label for="inqKC">المفهوم الرئيسي</label>
            <select class="select" id="inqKC"><option value="auto">تلقائي</option>${IB.keyConcepts.map(([a, e]) => `<option value="${a}" ${state.inqKC === a ? 'selected' : ''}>${a} (${e})</option>`).join('')}</select></div>
          <button class="btn btn-primary btn-lg" id="inqGo">${icon('sparkles')} ولّد الأسئلة</button>
        </div>
        <div class="chips" style="margin-top:12px">${['الطاقة الشمسية', 'حضارة دلمون', 'التنمر الإلكتروني', 'الذكاء الاصطناعي', 'ترشيد المياه', 'الزخرفة الإسلامية'].map((x) => `<button class="chip" data-inq-sample="${x}">${x}</button>`).join('')}</div>
      </div>
      <div id="inqOut"></div>`;
    if (state.inqTopic) generateInquiry(false);
  }
  function generateInquiry(award = true) {
    const topic = ($('#inqTopic').value || '').trim();
    if (!topic) { toast('اكتب عنوان الدرس أو فكرة المشروع أولاً', 'err'); $('#inqTopic').focus(); return; }
    state.inqTopic = topic; state.inqGC = $('#inqGC').value; state.inqKC = $('#inqKC').value;
    state.inquirySeed++;
    const r = MYP.seeded([...topic].reduce((a, ch) => a + ch.charCodeAt(0), 0) + state.inquirySeed * 131);
    const shuffle = (arr) => arr.map((v) => [r(), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
    const gcId = state.inqGC === 'auto' ? detectGC(topic) : state.inqGC;
    const gc = IB.globalContexts.find((g) => g.id === gcId);
    const kc = state.inqKC === 'auto' ? shuffle(IB.keyConcepts)[0][0] : state.inqKC;
    const fill = (q) => q.replace(/\{t\}/g, topic).replace(/\{c\}/g, kc).replace(/\{g\}/g, GC_PHRASE[gcId]);
    const sets = {
      f: [GC_Q[gcId].f, ...shuffle(Q_BANK.f).slice(0, 2)].map(fill),
      c: [GC_Q[gcId].c, ...shuffle(Q_BANK.c).slice(0, 2)].map(fill),
      d: [GC_Q[gcId].d, ...shuffle(Q_BANK.d).slice(0, 2)].map(fill)
    };
    const lps = shuffle(IB.learnerProfile).slice(0, 3);
    const soi = `يساعدنا فهم «${kc}» في ${topic} على إدراك ${GC_PHRASE[gcId]} واتخاذ قرارات أكثر وعياً.`;
    const cols = [['f', 'أسئلة واقعية', 'Factual', '01', 'إجابتها معلومات يمكن التحقق منها.'], ['c', 'أسئلة مفاهيمية', 'Conceptual', '02', 'تربط الأفكار بالمفاهيم الكبرى وتنقلها لسياقات جديدة.'], ['d', 'أسئلة جدلية', 'Debatable', '03', 'تحتمل أكثر من إجابة وتحتاج أدلة وموقفاً.']];
    $('#inqOut').innerHTML = `
      <div class="inq-ctx">
        <div class="card"><small class="eyebrow">السياق العالمي</small><b>${gc.ar}</b><small class="en muted">${gc.en}</small><p class="muted">${gc.hint}</p></div>
        <div class="card"><small class="eyebrow">المفهوم الرئيسي</small><b>${kc}</b><small class="en muted">${(IB.keyConcepts.find((k) => k[0] === kc) || [])[1] || ''}</small></div>
        <div class="card soi"><small class="eyebrow">عبارة استقصاء مقترحة</small><p>${esc(soi)}</p></div>
      </div>
      <div class="inq-cols">
        ${cols.map(([k, ar, en, e, d], ci) => `
          <div class="card inq-col q-${k}" style="animation-delay:${ci * 90}ms">
            <div class="inq-col-head"><span class="en">${e}</span><div><b>${ar}</b><small class="en">${en}</small></div></div>
            <p class="muted small">${d}</p>
            <ol>${sets[k].map((q) => `<li><span>${esc(q)}</span><button class="icon-btn sm" data-copy="${esc(q)}" title="نسخ">${icon('copy')}</button></li>`).join('')}</ol>
          </div>`).join('')}
      </div>
      <div class="card lp-card">
        <div class="card-title" style="margin-bottom:12px">${icon('compass')} سمات المتعلم التي ستنمّيها في هذا الاستقصاء</div>
        <div class="lp-grid">${lps.map((l) => `<div class="lp"><div><b>${l.ar} <small class="en muted">${l.en}</small></b><p class="muted">${esc((LP_REASON[l.ar] || '').replace(/\{t\}/g, topic))}</p></div></div>`).join('')}</div>
        <div class="row" style="margin-top:14px"><button class="btn btn-ghost btn-sm" id="inqAgain">${icon('refresh')} أسئلة أخرى</button><span class="spacer"></span><button class="btn btn-soft btn-sm" id="inqCopyAll">${icon('copy')} نسخ الكل</button></div>
      </div>`;
    $('#inqCopyAll').onclick = () => {
      const txt = `الموضوع: ${topic}\nالسياق العالمي: ${gc.ar}\nالمفهوم الرئيسي: ${kc}\nعبارة الاستقصاء: ${soi}\n\n` + cols.map(([k, ar]) => `${ar}:\n` + sets[k].map((q, i) => `${i + 1}. ${q}`).join('\n')).join('\n\n');
      copyText(txt).then(() => toast('تم نسخ كل الأسئلة ✓'));
    };
    $('#inqAgain').onclick = () => generateInquiry(true);
    if (award) Passport.award('inquiry', 5);
  }

  /* ---------- 9-c) بنك أخطاء الأبطال ---------- */
  function renderWisdomWall(body) {
    const list = D.wisdom.filter((w) => state.wisdomSubject === 'all' || w.subject === state.wisdomSubject);
    const used = [...new Set(D.wisdom.map((w) => w.subject))];
    body.innerHTML = `
      <div class="card wisdom-intro">
        <div><h3>بنك "أخطاء الأبطال" — Wall of Wisdom</h3><p class="muted">أخطاء حقيقية وقع فيها طلاب سابقون، وكيف صححوها ليصلوا إلى المستوى 7. اقلب البطاقة لترى الحل.</p></div>
        <div class="chips"><button class="chip ${state.wisdomSubject === 'all' ? 'active' : ''}" data-wsub="all">الكل</button>${used.map((id) => { const s = subj(id); return `<button class="chip ${state.wisdomSubject === id ? 'active' : ''}" data-wsub="${id}">${mk(s)} ${esc(s.name)}</button>`; }).join('')}</div>
      </div>
      <div class="wisdom-grid">
        ${list.map((w, i) => { const s = subj(w.subject); return `
          <button class="flip" data-flip style="--c:${s.color};animation-delay:${i * 50}ms" aria-label="اقلب البطاقة">
            <span class="flip-inner">
              <span class="flip-face front">
                <span class="row"><span class="badge">${mk(s)} ${esc(s.name)}</span><span class="crit crit-${w.criterion}">${w.criterion}</span><span class="spacer"></span><span class="lvl en">${w.from}</span></span>
                <span class="flip-label">الخطأ</span>
                <span class="flip-text">${esc(w.mistake)}</span>
                <span class="flip-hint">${icon('flip')} اضغط لترى كيف وصل إلى ${w.to}</span>
              </span>
              <span class="flip-face back">
                <span class="row"><span class="flip-label">التصحيح</span><span class="spacer"></span><span class="lvl up en">${w.from} → ${w.to}</span></span>
                <span class="flip-text">${esc(w.fix)}</span>
                <small class="muted">— ${esc(w.author || '')}</small>
              </span>
            </span>
          </button>`; }).join('') || '<div class="card empty">لا بطاقات لهذه المادة بعد.</div>'}
      </div>`;
  }

  /* ---------- 9-d) مشغّل وضع الإنقاذ ---------- */
  function renderSOSLauncher(body) {
    body.innerHTML = `
      <div class="card sos-launch">
        <div class="sos-launch-art">${icon('lifebuoy')}</div>
        <div class="grow">
          <h3>وضع الإنقاذ السريع — SOS Study Mode</h3>
          <p class="muted">لليلة الاختبار: أهم القواعد والأفكار، أكثر الأخطاء التي يخصم عليها المعلمون، ومؤقت بومودورو مع ضوضاء بيضاء للتركيز.</p>
          <div class="chips" style="margin-top:14px">${D.subjects.map((s) => `<button class="chip" data-sos-subject="${s.id}">${mk(s)} ${esc(s.name)}</button>`).join('')}</div>
        </div>
      </div>`;
  }

  /* ======================================================================
     10) وضع الإنقاذ SOS + مؤقت بومودورو + ضوضاء بيضاء
     ====================================================================== */
  const Pomo = { mode: 'focus', left: 25 * 60, total: 25 * 60, running: false, timer: null, sessions: 0, audio: null, noise: null };
  function openSOS(subjectId) {
    if ($('.sos-overlay')) return;
    let sid = subjectId || (D.assessments.filter(forSection).filter((a) => daysBetween(now(), parseDate(a.date)) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0] || {}).subject || D.subjects[0].id;
    const el = document.createElement('div');
    el.className = 'sos-overlay';
    document.body.appendChild(el); document.body.classList.add('no-scroll');
    requestAnimationFrame(() => el.classList.add('in'));
    const draw = () => {
      const s = subj(sid); const data = D.sos[sid] || { ideas: [], mistakes: [] };
      const checks = readLS(LS.sosChecks, {}); const done = checks[sid] || [];
      const nextA = D.assessments.filter(forSection).filter((a) => a.subject === sid && daysBetween(now(), parseDate(a.date)) >= 0).sort((a, b) => a.date.localeCompare(b.date))[0];
      el.innerHTML = `
        <div class="sos-top">
          <div class="row"><span class="sos-badge">SOS</span><b>وضع الإنقاذ السريع</b></div>
          <div class="chips scroll sos-subjects">${D.subjects.map((x) => `<button class="chip ${x.id === sid ? 'active' : ''}" data-sos-pick="${x.id}">${mk(x)} ${esc(x.name)}</button>`).join('')}</div>
          <button class="icon-btn" data-sos-close aria-label="خروج">${icon('x')}</button>
        </div>
        <div class="sos-grid">
          <section class="sos-panel" style="--c:${s.color}">
            <h3>${mk(s)} أهم القواعد والأفكار <small class="muted">${done.length}/${data.ideas.length}</small></h3>
            <ul class="sos-list">${data.ideas.map((t, i) => `<li><label class="check"><input type="checkbox" data-sos-check="${i}" ${done.includes(i) ? 'checked' : ''}><span>${esc(t)}</span></label></li>`).join('') || '<li class="muted">لم تُضف أفكار بعد.</li>'}</ul>
            <h3 class="warn-h">أخطاء يخصم عليها المعلمون</h3>
            <ul class="sos-list bad">${data.mistakes.map((t) => `<li>${esc(t)}</li>`).join('') || '<li class="muted">—</li>'}</ul>
            ${nextA ? `<div class="sos-next"> ${esc(nextA.title)} — <b>${relDay(nextA.date, now())}</b> · المعيار ${esc(nextA.criteria)}</div>` : ''}
            <div class="row wrap" style="margin-top:12px">${D.files.filter((f) => f.subject === sid && (f.tags || []).includes('مراجعة نهائية')).map((f) => `<button class="btn btn-ghost btn-sm" data-preview="${f.id}">${icon('file')} ${esc(f.title)}</button>`).join('')}</div>
          </section>
          <section class="sos-panel pomo">
            <div class="seg seg-full" id="pomoModes">
              <button data-pm="focus" class="${Pomo.mode === 'focus' ? 'active' : ''}">تركيز 25</button>
              <button data-pm="short" class="${Pomo.mode === 'short' ? 'active' : ''}">راحة 5</button>
              <button data-pm="long" class="${Pomo.mode === 'long' ? 'active' : ''}">راحة 15</button>
            </div>
            <div class="pomo-ring"><svg viewBox="0 0 220 220"><circle cx="110" cy="110" r="96" class="ring-bg"/><circle cx="110" cy="110" r="96" class="ring-fg pomo-fg" id="pomoFg" stroke-dasharray="${2 * Math.PI * 96}"/></svg>
              <div class="pomo-center"><b class="en" id="pomoTime">25:00</b><small id="pomoLabel">جلسة تركيز</small></div></div>
            <div class="row pomo-ctrls">
              <button class="icon-btn" id="pomoReset" title="إعادة">${icon('reset')}</button>
              <button class="btn btn-primary btn-lg pomo-main" id="pomoToggle">${icon('play')} ابدأ</button>
              <button class="icon-btn ${Pomo.noise ? 'on' : ''}" id="pomoNoise" title="ضوضاء بيضاء للتركيز">${icon('volume')}</button>
            </div>
            <p class="muted pomo-sessions">جلسات مكتملة اليوم: <b class="en">${Pomo.sessions}</b> ${'<i class="pomo-dot"></i>'.repeat(Math.min(Pomo.sessions, 8))}</p>
            <p class="pomo-tip">ضع الهاتف بعيداً، واكتب ما يشتت ذهنك على ورقة جانبية لتعود إليه لاحقاً.</p>
          </section>
        </div>`;
      drawPomo();
    };
    const close = () => { el.classList.remove('in'); stopNoise(); setTimeout(() => { el.remove(); if (!$('.modal-wrap')) document.body.classList.remove('no-scroll'); }, 300); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape' && !$('.modal-wrap')) close(); };
    document.addEventListener('keydown', onKey);
    el.addEventListener('click', (e) => {
      const t = e.target;
      if (t.closest('[data-sos-close]')) return close();
      const pick = t.closest('[data-sos-pick]'); if (pick) { sid = pick.dataset.sosPick; return draw(); }
      const pm = t.closest('[data-pm]'); if (pm) { setPomoMode(pm.dataset.pm); $$('#pomoModes button', el).forEach((b) => b.classList.toggle('active', b === pm)); return; }
      if (t.closest('#pomoToggle')) return togglePomo();
      if (t.closest('#pomoReset')) { setPomoMode(Pomo.mode); return; }
      if (t.closest('#pomoNoise')) { Pomo.noise ? stopNoise() : startNoise(); t.closest('#pomoNoise').classList.toggle('on', !!Pomo.noise); }
    });
    el.addEventListener('change', (e) => {
      const c = e.target.closest('[data-sos-check]'); if (!c) return;
      const checks = readLS(LS.sosChecks, {}); const arr = new Set(checks[sid] || []);
      c.checked ? arr.add(+c.dataset.sosCheck) : arr.delete(+c.dataset.sosCheck);
      checks[sid] = [...arr]; writeLS(LS.sosChecks, checks);
      const h = c.closest('.sos-panel').querySelector('h3 small'); if (h) h.textContent = `${arr.size}/${(D.sos[sid] || { ideas: [] }).ideas.length}`;
    });
    draw();
  }
  function setPomoMode(m) {
    clearInterval(Pomo.timer); Pomo.running = false; Pomo.mode = m;
    Pomo.total = Pomo.left = { focus: 25, short: 5, long: 15 }[m] * 60;
    drawPomo();
  }
  function togglePomo() {
    if (Pomo.running) { clearInterval(Pomo.timer); Pomo.running = false; drawPomo(); return; }
    Pomo.running = true;
    const endAt = Date.now() + Pomo.left * 1000;
    Pomo.timer = setInterval(() => {
      Pomo.left = Math.max(0, Math.round((endAt - Date.now()) / 1000));
      if (Pomo.left === 0) {
        clearInterval(Pomo.timer); Pomo.running = false; beep();
        if (Pomo.mode === 'focus') { Pomo.sessions++; Passport.award('pomodoro', 10); celebrate(' أحسنت! أكملت جلسة تركيز — خذ راحة قصيرة.'); setPomoMode(Pomo.sessions % 4 === 0 ? 'long' : 'short'); }
        else { toast('انتهت الراحة — هيا إلى جلسة جديدة', 'info'); setPomoMode('focus'); }
        const s = $('.pomo-sessions'); if (s) s.innerHTML = `جلسات مكتملة اليوم: <b class="en">${Pomo.sessions}</b> ${'<i class="pomo-dot"></i>'.repeat(Math.min(Pomo.sessions, 8))}`;
        $$('#pomoModes button').forEach((b) => b.classList.toggle('active', b.dataset.pm === Pomo.mode));
      }
      drawPomo();
    }, 250);
    drawPomo();
  }
  function drawPomo() {
    const t = $('#pomoTime'); if (!t) return;
    t.textContent = `${pad(Math.floor(Pomo.left / 60))}:${pad(Pomo.left % 60)}`;
    $('#pomoLabel').textContent = Pomo.mode === 'focus' ? (Pomo.running ? 'ركّز… أنت تستطيع' : 'جلسة تركيز') : 'وقت الراحة';
    const C = 2 * Math.PI * 96; const fg = $('#pomoFg');
    fg.style.strokeDashoffset = C * (Pomo.left / Pomo.total);
    fg.classList.toggle('break', Pomo.mode !== 'focus');
    $('#pomoToggle').innerHTML = Pomo.running ? `${icon('pause')} إيقاف مؤقت` : `${icon('play')} ${Pomo.left < Pomo.total ? 'استئناف' : 'ابدأ'}`;
    document.title = Pomo.running ? ` ${t.textContent} — وضع الإنقاذ` : 'ميثاق MYP — منصة طلاب البكالوريا الدولية';
  }
  function audioCtx() { Pomo.audio = Pomo.audio || new (window.AudioContext || window.webkitAudioContext)(); return Pomo.audio; }
  function beep() {
    try { const ctx = audioCtx(); [0, .25, .5].forEach((d) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = 880; o.connect(g); g.connect(ctx.destination); g.gain.setValueAtTime(.2, ctx.currentTime + d); g.gain.exponentialRampToValueAtTime(.001, ctx.currentTime + d + .2); o.start(ctx.currentTime + d); o.stop(ctx.currentTime + d + .22); }); } catch (e) { /* لا صوت */ }
  }
  function startNoise() {
    try {
      const ctx = audioCtx(); const len = ctx.sampleRate * 2; const buf = ctx.createBuffer(1, len, ctx.sampleRate); const data = buf.getChannelData(0);
      let last = 0; for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.02 * w) / 1.02; data[i] = last * 3.2; } // ضوضاء بنية هادئة
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; const g = ctx.createGain(); g.gain.value = .35; src.connect(g); g.connect(ctx.destination); src.start();
      Pomo.noise = src; toast(' ضوضاء التركيز تعمل');
    } catch (e) { toast('المتصفح لا يدعم الصوت', 'err'); }
  }
  function stopNoise() { if (Pomo.noise) { try { Pomo.noise.stop(); } catch (e) { /* */ } Pomo.noise = null; } }

  /* ======================================================================
     جواز MYP — العرض
     ====================================================================== */
  function renderPassport() {
    const p = Passport.get(); const lv = Passport.level(p.points); const sec = curSection();
    const st = Object.assign({ visits: 0, files: 0, inquiry: 0, pomodoro: 0, calc: 0, wisdom: 0, stories: 0, events: 0, caught: 0 }, p.stats);
    // نمط زخرفي حتمي (QR تجميلي)
    const hash = [...p.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const r = MYP.seeded(hash); const cells = Array.from({ length: 49 }, () => r() > .5);
    $('#passportBody').innerHTML = `
      <div class="pass-layout">
        <div class="passport-card" id="passCard">
          <div class="pc-shine"></div>
          <div class="pc-top"><span class="brand-mark sm">م</span><div><b>MYP PASSPORT</b><small>${esc(CFG.SCHOOL_NAME)}</small></div><span class="pc-chip"></span></div>
          <div class="pc-body">
            <div class="pc-avatar">${p.name ? esc(p.name.trim()[0]) : icon('idcard')}</div>
            <div class="grow">
              <input class="pc-name" id="passName" value="${esc(p.name)}" placeholder="اكتب اسمك هنا " maxlength="40" aria-label="اسم الطالب">
              <p>${esc(sec.myp)} · ${esc(sec.name)}</p>
              <p class="en pc-id">${esc(p.id)}</p>
            </div>
            <div class="pc-qr">${cells.map((c) => `<i class="${c ? 'on' : ''}"></i>`).join('')}</div>
          </div>
          <div class="pc-foot">
            <div><small>النقاط</small><b class="en">${p.points}</b></div>
            <div><small>المستوى</small><b>${lv.cur.name}</b></div>
            <div><small>الأوسمة</small><b class="en">${p.badges.length}/${BADGES.length}</b></div>
          </div>
        </div>
        <div class="card">
          <div class="card-title" style="margin-bottom:10px">${icon('star')} التقدّم للمستوى التالي</div>
          <div class="lvl-bar"><span style="width:${lv.pct}%"></span></div>
          <p class="muted" style="margin-top:8px">${lv.next ? `باقي <b>${lv.next.min - p.points}</b> نقطة لتصبح <b>${lv.next.name}</b>` : 'وصلت لأعلى مستوى! '}</p>
          <div class="stat-grid">
            ${[['ملفات عاينتها', st.files], ['استقصاءات', st.inquiry], ['جلسات تركيز', st.pomodoro], ['حسابات', st.calc], ['حِكم قلبتها', st.wisdom], ['قصص صباحية', st.stories], ['فعاليات تهمك', st.events], ['أيام نشاط', p.days.length]].map(([l, v]) => `<div class="stat"><b class="en">${v}</b><small>${l}</small></div>`).join('')}
          </div>
        </div>
      </div>
      <div class="card" style="margin-top:18px">
        <div class="card-title" style="margin-bottom:14px">${icon('medal')} الأوسمة والأختام</div>
        <div class="badge-grid">
          ${BADGES.map((b) => { const on = p.badges.includes(b.id); return `<div class="stamp ${on ? 'on' : ''}" title="${esc(b.hint)}"><span class="stamp-emoji">${icon(on ? 'medal' : 'lock')}</span><b>${b.name}</b><small>${on ? (b.lp ? 'سمة: ' + b.lp : 'مكتمل') : b.hint}</small></div>`; }).join('')}
        </div>
        <div class="row" style="margin-top:16px"><span class="muted small">تُحفظ بيانات الجواز على هذا الجهاز فقط.</span><span class="spacer"></span><button class="btn btn-ghost btn-sm" id="passReset">${icon('trash')} إعادة تعيين الجواز</button></div>
      </div>`;
    // ميلان ثلاثي الأبعاد للبطاقة
    const card = $('#passCard');
    card.addEventListener('pointermove', (e) => { const r2 = card.getBoundingClientRect(); const x = (e.clientX - r2.left) / r2.width - .5, y = (e.clientY - r2.top) / r2.height - .5; card.style.transform = `perspective(900px) rotateY(${x * 10}deg) rotateX(${-y * 10}deg)`; card.style.setProperty('--mx', (x + .5) * 100 + '%'); card.style.setProperty('--my', (y + .5) * 100 + '%'); });
    card.addEventListener('pointerleave', () => { card.style.transform = ''; });
    $('#passName').addEventListener('change', (e) => { const pp = Passport.get(); pp.name = e.target.value.trim(); Passport.save(pp); renderPassport(); renderHero(); toast('تم حفظ الاسم ✓'); });
    $('#passReset').onclick = async () => { if (await MYP.confirmDialog('سيتم حذف نقاطك وأوسمتك من هذا الجهاز. متأكد؟', { okText: 'إعادة التعيين' })) { localStorage.removeItem(LS.passport); Passport.visit(); renderPassport(); } };
  }

  /* ======================================================================
     11) لوحة البحث السريع (Ctrl + K)
     ====================================================================== */
  function openPalette() {
    const m = openModal({
      title: `${icon('search')} بحث سريع`, size: 'md', cls: 'palette',
      body: `<div class="search-box"><span>${icon('search')}</span><input class="input input-lg" id="palQ" placeholder="اكتب: معادلات، دلمون، حاسبة، رحلة…" autocomplete="off"></div><div id="palRes" class="pal-res"></div>`
    });
    const tools = [
      { t: 'حاسبة معايير IB', s: 'أدوات', go: '#tools/calc', e: icon('calc') }, { t: 'مولّد أسئلة الاستقصاء', s: 'أدوات', go: '#tools/inquiry', e: icon('search') },
      { t: 'أخطاء الأبطال', s: 'أدوات', go: '#tools/wisdom', e: icon('bulb') }, { t: 'وضع الإنقاذ SOS', s: 'أدوات', act: () => openSOS(), e: icon('lifebuoy') },
      { t: 'الجدول الدراسي', s: 'صفحات', go: '#timetable', e: icon('calendar') }, { t: 'جواز MYP', s: 'صفحات', go: '#passport', e: icon('idcard') }, { t: 'العد التنازلي', s: 'صفحات', go: '#countdown', e: icon('clock') }
    ];
    let items = [];
    const draw = () => {
      const q = $('#palQ').value.trim().toLowerCase();
      const match = (s) => !q || s.toLowerCase().includes(q);
      items = [
        ...tools.filter((x) => match(x.t)),
        ...D.files.filter((f) => match(f.title + ' ' + f.unit + ' ' + subj(f.subject).name + ' ' + (f.tags || []).join(' '))).slice(0, 8).map((f) => ({ t: f.title, s: subj(f.subject).name + ' · ' + f.type, e: icon('file'), act: () => openPreview(f.id) })),
        ...D.events.filter((e) => match(e.title + ' ' + e.category)).slice(0, 4).map((e) => ({ t: e.title, s: 'فعالية · ' + fmtShort(e.date), e: icon('calendar'), go: '#events' })),
        ...D.terms.filter((t) => match(t.en + ' ' + t.ar)).slice(0, 4).map((t) => ({ t: t.ar + ' — ' + t.en, s: 'مصطلح IB', e: icon('bulb'), act: () => openModal({ title: `${icon('bulb')} ${esc(t.ar)}`, size: 'sm', body: `<p class="term-en en">${esc(t.en)}</p><p class="term-def">${esc(t.def)}</p><p class="term-ex">${esc(t.example || '')}</p>` }) }))
      ].slice(0, 14);
      $('#palRes').innerHTML = items.map((x, i) => `<button class="pal-item ${i === 0 ? 'sel' : ''}" data-pi="${i}"><span class="pal-e">${x.e}</span><span class="grow"><b>${esc(x.t)}</b><small>${esc(x.s)}</small></span>${icon('chevL')}</button>`).join('') || '<div class="empty">لا نتائج</div>';
    };
    const run = (i) => { const x = items[i]; if (!x) return; m.close(); setTimeout(() => { if (x.go) location.hash = x.go; else x.act(); }, 120); };
    $('#palQ').addEventListener('input', draw);
    $('#palQ').addEventListener('keydown', (e) => {
      const all = $$('.pal-item', m.el); let i = all.findIndex((b) => b.classList.contains('sel'));
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); i = (i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length; all.forEach((b, j) => b.classList.toggle('sel', j === i)); all[i] && all[i].scrollIntoView({ block: 'nearest' }); }
      if (e.key === 'Enter') run(Math.max(0, i));
    });
    m.el.addEventListener('click', (e) => { const b = e.target.closest('[data-pi]'); if (b) run(+b.dataset.pi); });
    draw();
  }

  /* ======================================================================
     شريط الإعلان
     ====================================================================== */
  function renderAnnounce() {
    const a = D.settings.announcement || {}; const el = $('#announce');
    const dismissed = localStorage.getItem(LS.announce) === a.text;
    if (!a.show || !a.text || dismissed) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = `<div class="announce-inner"><span class="announce-pulse"></span>${a.link ? `<a href="${esc(a.link)}">${esc(a.text)}</a>` : `<span>${esc(a.text)}</span>`}<button aria-label="إخفاء" data-dismiss>${icon('x')}</button></div>`;
  }

  /* ======================================================================
     12) ربط الأحداث (Event Delegation) والتشغيل
     ====================================================================== */
  function bind() {
    window.addEventListener('hashchange', route);
    window.addEventListener('resize', debounce(moveInk, 100));
    $('#themeToggle').addEventListener('click', MYP.toggleTheme);
    $('#openPalette').addEventListener('click', openPalette);
    $('#openSOS').addEventListener('click', () => openSOS());
    $('#cdAll').addEventListener('click', openAllMilestones);
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!$('.palette')) openPalette(); }
      if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName) && !$('.modal-wrap')) { e.preventDefault(); openPalette(); }
    });

    $('#sectionSelect').addEventListener('change', (e) => setSection(e.target.value));
    $('#vaultSearch').addEventListener('input', debounce((e) => { state.vault.q = e.target.value; renderVault(); }, 150));
    $('#vaultSubject').addEventListener('change', (e) => { state.vault.subject = e.target.value; state.vault.path = e.target.value === 'all' ? [] : [e.target.value]; renderVault(); });
    $('#vaultCriterion').addEventListener('change', (e) => { state.vault.criterion = e.target.value; renderVault(); });
    $('#vaultType').addEventListener('change', (e) => { state.vault.type = e.target.value; renderVault(); });

    document.addEventListener('input', (e) => {
      const r = e.target.closest('[data-crit]');
      if (r) { state.calc.scores[r.dataset.crit] = +r.value; $$(`[data-set^="${r.dataset.crit}:"]`).forEach((b) => b.classList.toggle('on', b.dataset.set === `${r.dataset.crit}:${r.value}`)); updateCalc(); }
    });
    document.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'calcSubject') { state.calc.subject = t.value; renderTools(); }
      if (t.matches('[data-caught]')) {
        const caught = readLS(LS.caught, {}); const k = D.pulse.date; const set = new Set(caught[k] || []);
        if (t.checked) { set.add(t.dataset.caught); Passport.award('caught', 4); } else set.delete(t.dataset.caught);
        caught[k] = [...set]; writeLS(LS.caught, caught); renderPulse();
      }
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'inqTopic') generateInquiry(); });

    // تفويض النقرات لكل العناصر الديناميكية
    document.addEventListener('click', (e) => {
      const t = e.target; let el;
      if ((el = t.closest('[data-story]'))) return openStories(+el.dataset.story);
      if ((el = t.closest('#pulseTabs [data-tab]'))) { state.pulseTab = el.dataset.tab; return renderPulse(); }
      if ((el = t.closest('[data-preview]'))) return openPreview(el.dataset.preview);
      if ((el = t.closest('[data-assess]'))) return openAssessment(el.dataset.assess);
      if ((el = t.closest('#cdScope [data-scope]'))) { state.cdScope = el.dataset.scope; state.cdSelected = null; return renderCountdown(); }
      if ((el = t.closest('[data-cd]'))) { state.cdSelected = el.dataset.cd; return renderCountdown(); }
      if ((el = t.closest('#radarWeek [data-week]'))) { state.radarWeek = +el.dataset.week; return renderRadar(); }
      if ((el = t.closest('[data-heat]'))) return openDay(el.dataset.heat);
      if ((el = t.closest('[data-section]'))) return setSection(el.dataset.section);
      if ((el = t.closest('[data-ttall]'))) { state.ttHidden.clear(); return renderTimetable(); }
      if ((el = t.closest('[data-ttsub]'))) {
        const id = el.dataset.ttsub;
        // النقر الأول يعزل المادة، والنقرات التالية تبدّل الظهور
        if (!state.ttHidden.size) D.subjects.forEach((s) => s.id !== id && state.ttHidden.add(s.id));
        else state.ttHidden.has(id) ? state.ttHidden.delete(id) : state.ttHidden.add(id);
        if (state.ttHidden.size === D.subjects.length) state.ttHidden.clear();
        return renderTimetable();
      }
      if ((el = t.closest('[data-ttday]'))) { state.ttDay = +el.dataset.ttday; return renderTimetable(); }
      if ((el = t.closest('[data-cell]'))) return openCell(el.dataset.cell);
      if ((el = t.closest('#vaultMode [data-mode]'))) { state.vault.mode = el.dataset.mode; return renderVault(); }
      if ((el = t.closest('[data-tag]'))) { const tg = el.dataset.tag; state.vault.tags.has(tg) ? state.vault.tags.delete(tg) : state.vault.tags.add(tg); return renderVault(); }
      if ((el = t.closest('[data-into]'))) { state.vault.path.push(el.dataset.into); if (state.vault.path.length === 1) state.vault.subject = el.dataset.into; return renderVault(); }
      if ((el = t.closest('[data-depth]'))) { state.vault.path = state.vault.path.slice(0, +el.dataset.depth); state.vault.subject = state.vault.path[0] || 'all'; return renderVault(); }
      if ((el = t.closest('[data-vclear]'))) { Object.assign(state.vault, { q: '', criterion: 'all', type: 'all', tags: new Set() }); return renderVault(); }
      if ((el = t.closest('[data-evcat]'))) { state.evCat = el.dataset.evcat; return renderEvents(); }
      if ((el = t.closest('[data-interest]'))) {
        const arr = readLS(LS.interested, []); const id = el.dataset.interest; const i = arr.indexOf(id);
        if (i >= 0) arr.splice(i, 1); else { arr.push(id); Passport.award('events', 3); toast('سنذكّرك بهذه الفعالية في صفحتك'); }
        writeLS(LS.interested, arr); return renderEvents();
      }
      if ((el = t.closest('[data-ics]'))) return downloadICS(el.dataset.ics);
      if ((el = t.closest('[data-ach]'))) return openAchievement(+el.dataset.ach);
      if ((el = t.closest('#toolTabs [data-tool]'))) { state.tool = el.dataset.tool; history.replaceState(null, '', '#tools/' + state.tool); return renderTools(); }
      if ((el = t.closest('[data-set]'))) { const [k, v] = el.dataset.set.split(':'); state.calc.scores[k] = +v; const rg = $(`[data-crit="${k}"]`); if (rg) rg.value = v; $$(`[data-set^="${k}:"]`).forEach((b) => b.classList.toggle('on', b === el)); return updateCalc(); }
      if (t.closest('#calcReset')) { state.calc.scores = { A: 0, B: 0, C: 0, D: 0 }; return renderTools(); }
      if (t.closest('#calcCopy')) { const c = state.calc; const tot = Object.values(c.scores).reduce((a, b) => a + b, 0); const g = IB.gradeFor(tot); return copyText(`${subj(c.subject).name}: A=${c.scores.A} B=${c.scores.B} C=${c.scores.C} D=${c.scores.D} → المجموع ${tot}/32 → الدرجة ${g.grade} (${g.label})`).then(() => toast('تم النسخ ✓')); }
      if (t.closest('#inqGo')) return generateInquiry();
      if ((el = t.closest('[data-inq-sample]'))) { $('#inqTopic').value = el.dataset.inqSample; return generateInquiry(); }
      if ((el = t.closest('[data-copy]'))) return copyText(el.dataset.copy).then(() => toast('تم نسخ السؤال ✓'));
      if ((el = t.closest('[data-wsub]'))) { state.wisdomSubject = el.dataset.wsub; return renderTools(); }
      if ((el = t.closest('[data-flip]'))) { el.classList.toggle('flipped'); if (el.classList.contains('flipped') && !el.dataset.awarded) { el.dataset.awarded = 1; Passport.award('wisdom', 2); } return; }
      if ((el = t.closest('[data-sos-subject]'))) { $$('.modal-wrap').forEach((w) => w.remove()); document.body.classList.remove('no-scroll'); return openSOS(el.dataset.sosSubject); }
      if (t.closest('[data-open-sos]')) return openSOS();
      if (t.closest('[data-dismiss]')) { localStorage.setItem(LS.announce, D.settings.announcement.text); return renderAnnounce(); }
    });
  }

  function setSection(id) {
    state.section = id; localStorage.setItem(LS.section, id); state.cdSelected = null;
    toast(`تم التبديل إلى ${Store.section(id).myp} · ${Store.section(id).name}`, 'info');
    renderRoute(state.route); if (state.route !== 'home') renderHero();
  }

  /** إعادة رسم كل شيء عند تعديل البيانات من لوحة التحكم (تبويب آخر) */
  Store.subscribe((data, info = {}) => {
    D = data; applyBranding(); renderAnnounce(); renderRoute(state.route);
    toast(info.remote ? 'وصل تحديث جديد من الإدارة' : 'تم تحديث المحتوى من لوحة التحكم', 'info');
  });

  function applyBranding() {
    $('#brandName').textContent = CFG.SITE_NAME;
    $('#brandSchool').textContent = CFG.SCHOOL_NAME;
    $('#footText').textContent = `© ${CFG.ACADEMIC_YEAR} ${CFG.SITE_NAME} — ${CFG.SCHOOL_NAME} · مملكة البحرين `;
  }

  function fillIcons(root = document) { $$('[data-ic]', root).forEach((el) => { el.outerHTML = icon(el.dataset.ic); }); }

  async function init() {
    MYP.initTheme();
    fillIcons();
    applyBranding();
    if (!D.sections.find((s) => s.id === state.section)) state.section = D.sections[0].id;
    bind();
    renderAnnounce();
    // الوضع السحابي: نجلب أحدث نسخة منشورة قبل الرسم الأول (بحد أقصى 4 ثوانٍ، ثم نكمل بآخر نسخة محفوظة)
    if (Store.isCloud()) {
      document.body.classList.add('cloud-loading');
      await Promise.race([Store.syncFromRemote(), new Promise((r) => setTimeout(r, 4000))]);
      D = Store.get();
      document.body.classList.remove('cloud-loading');
    }
    Passport.visit();
    route();
    if (NOW_OVERRIDE) toast(`وضع المحاكاة: الوقت ${fmtFull(now())} ${pad(now().getHours())}:${pad(now().getMinutes())}`, 'info', 4000);

    // المؤقتات الحية
    setInterval(() => { if (state.route === 'home') tickCountdown(); const c = $('#liveClock'); if (c) { const n = now(); c.textContent = `${pad(n.getHours())}:${pad(n.getMinutes())}`; } }, 1000);
    setInterval(() => { if (state.route === 'home') renderNow(); if (state.route === 'timetable') renderTimetable(); }, 30000);

    // التحديث الحي: أي تعديل ينشره الأدمن يظهر هنا خلال ثوانٍ دون إعادة تحميل الصفحة
    Store.startLive();
  }

  init();
})();
