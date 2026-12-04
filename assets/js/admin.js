/* ==========================================================================
   ميثاق MYP — لوحة التحكم الإدارية (Admin Dashboard)
   --------------------------------------------------------------------------
   - تسجيل دخول بكلمة مرور (config.js أو كلمة مُغيّرة من الإعدادات)
   - محرك CRUD عام قائم على المخططات (Schema-driven) لكل الأقسام
   - محرر جدول دراسي شبكي، محرر SOS، إعدادات، تصدير/استيراد JSON
   - الحفظ في localStorage + دفع اختياري إلى Supabase / Google Sheets
   ========================================================================== */
(function () {
  'use strict';
  const { $, $$, esc, icon, uid, toast, openModal, confirmDialog, fmtDate, fmtShort, parseDate, toISODate, relDay, md, IB, debounce, sha256, download, DAY_NAMES, clone } = MYP;
  const CFG = window.MYP_CONFIG;
  const K = {
    session: 'mithaq-myp:admin-session',
    pwHash: 'mithaq-myp:admin-pw-hash',
    fails: 'mithaq-myp:admin-fails',
    log: 'mithaq-myp:admin-log'
  };

  let D = Store.get();
  let page = 'overview';

  /* ======================================================================
     1) المصادقة (Authentication)
     ======================================================================
     - الوضع المحلي: كلمة مرور من config.js (حماية على مستوى الواجهة فقط).
     - الوضع السحابي (Supabase): تسجيل دخول حقيقي عبر Supabase Auth؛ قاعدة البيانات
       نفسها ترفض أي كتابة من غير الأدمن (سياسات RLS في README) حتى لو قرأ أحدٌ الكود. */
  function isLoggedIn() {
    const exp = +sessionStorage.getItem(K.session) || 0;
    if (Store.needsCloudLogin() && !Store.authUser()) return false;
    return exp > Date.now();
  }
  function startSession() { sessionStorage.setItem(K.session, String(Date.now() + (CFG.ADMIN_SESSION_MINUTES || 240) * 60000)); }
  async function checkPassword(pw) {
    const override = localStorage.getItem(K.pwHash);
    if (override) return (await sha256(pw)) === override;
    return pw === CFG.ADMIN_PASSWORD;
  }
  function showLogin() {
    $('#login').hidden = false; $('#admin').hidden = true;
    $('#pwShow').innerHTML = icon('eye');
    $('#pwShow').onclick = () => { const i = $('#pw'); i.type = i.type === 'password' ? 'text' : 'password'; };
    const cloud = Store.needsCloudLogin();
    $('#emailField').hidden = !cloud; $('#email').required = cloud;
    $('#loginMode').textContent = cloud ? 'الدخول بحساب الأدمن في Supabase — التعديلات تُنشر لكل الأجهزة.' : 'وضع محلي: التعديلات تُحفظ على هذا المتصفح فقط.';
    if (cloud) setTimeout(() => $('#email').focus(), 50);
    $('#loginForm').onsubmit = async (e) => {
      e.preventDefault();
      const f = JSON.parse(localStorage.getItem(K.fails) || '{"n":0,"until":0}');
      if (f.until > Date.now()) { showErr(`محاولات كثيرة. حاول بعد ${Math.ceil((f.until - Date.now()) / 1000)} ثانية`); return; }
      let okLogin = false;
      if (Store.needsCloudLogin()) {
        const btn = $('#loginForm [type=submit]'); btn.disabled = true;
        try { await Store.signIn($('#email').value.trim(), $('#pw').value); okLogin = true; }
        catch (err) { showErr(/invalid|credentials/i.test(err.message) ? 'البريد أو كلمة المرور غير صحيحة' : 'تعذر الدخول: ' + err.message); }
        btn.disabled = false;
        if (!okLogin) { const card = $('.login-card'); card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake'); return; }
      } else okLogin = await checkPassword($('#pw').value);
      if (okLogin) {
        localStorage.removeItem(K.fails); startSession(); boot();
      } else {
        f.n++; if (f.n >= 5) { f.until = Date.now() + 30000; f.n = 0; }
        localStorage.setItem(K.fails, JSON.stringify(f));
        showErr('كلمة المرور غير صحيحة');
        const card = $('.login-card'); card.classList.remove('shake'); void card.offsetWidth; card.classList.add('shake');
      }
    };
    const showErr = (m) => { const el = $('#loginErr'); el.textContent = m; el.hidden = false; };
  }

  /* ======================================================================
     2) الحفظ + السجل + المزامنة السحابية
     ====================================================================== */
  /** النشر السحابي (مؤجَّل قليلاً لتجميع التعديلات المتتالية في طلب واحد) */
  let conflictWarned = false;
  const pushRemote = debounce(async () => {
    if (!Store.isCloud()) return;
    setSaveState('syncing');
    try {
      // حماية من الكتابة فوق تعديلات أدمن آخر نُشرت من جهاز مختلف
      if (!conflictWarned && await Store.hasRemoteUpdate()) {
        conflictWarned = true;
        setSaveState('err', 'نسخة أحدث في السحابة');
        toast('توجد نسخة أحدث في السحابة من جهاز آخر. اسحبها من الإعدادات أولاً، أو احفظ مجدداً لاستبدالها.', 'err', 7000);
        return;
      }
      conflictWarned = false;
      await Store.pushToRemote();
      setSaveState('ok', 'نُشر لكل الأجهزة');
    } catch (e) { setSaveState('err', 'لم يُنشر سحابياً'); toast('فشل النشر السحابي: ' + e.message + ' — التعديل محفوظ محلياً وسيُعاد النشر مع الحفظ القادم.', 'err', 6000); }
  }, 1200);
  function commit(msg) {
    Store.save(D);
    D = Store.get();
    if (msg) log(msg);
    if (Store.isCloud()) setSaveState('syncing', 'بانتظار النشر…'); else setSaveState('ok', 'حُفظ على هذا الجهاز');
    pushRemote();
  }
  /** مؤشر الحفظ في الشريط العلوي — يوضح دائماً هل التعديلات تصل لكل الأجهزة أم لا */
  const idleText = () => (Store.isCloud() ? 'متصل بالسحابة' : 'وضع محلي — لا يصل للزوار');
  function setSaveState(s, text) {
    const el = $('#saveState'); if (!el) return;
    el.className = 'save-state ' + s + (Store.isCloud() ? ' cloud' : ' local');
    el.title = Store.isCloud() ? 'التعديلات تُنشر إلى ' + Store.adapter().label : 'أضف مفاتيح Supabase في config.js لتظهر التعديلات لكل الأجهزة';
    el.innerHTML = `<span class="dot"></span> ${text || { ok: 'تم الحفظ', syncing: 'جارٍ المزامنة…', err: 'خطأ في المزامنة', idle: idleText() }[s]}`;
    clearTimeout(setSaveState.t);
    if (s === 'ok') setSaveState.t = setTimeout(() => setSaveState('idle'), 2500);
  }
  function log(msg) {
    const arr = JSON.parse(localStorage.getItem(K.log) || '[]');
    arr.unshift({ t: Date.now(), msg }); localStorage.setItem(K.log, JSON.stringify(arr.slice(0, 40)));
  }

  /* ======================================================================
     3) أدوات مساعدة للنماذج
     ====================================================================== */
  const getPath = (path) => path.split('.').reduce((o, k) => o[k], D);
  const subjOpts = (withAll = false) => [...(withAll ? [['all', 'كل المواد']] : []), ...D.subjects.map((s) => [s.id, `${s.icon} ${s.name}`])];
  const sectionOpts = () => [['all', 'كل الشُّعب'], ...D.sections.map((s) => [s.id, `${s.myp} — ${s.name}`])];
  const subjName = (id) => { const s = D.subjects.find((x) => x.id === id); return s ? `${s.icon} ${s.name}` : (id || '—'); };
  const subjChip = (id) => { const s = D.subjects.find((x) => x.id === id); return s ? `<span class="tag" style="--c:${s.color}">${s.icon} ${esc(s.name)}</span>` : '<span class="muted">—</span>'; };
  const critBadge = (c) => (c || '').split(',').map((x) => x.trim()).filter(Boolean).map((x) => `<span class="crit crit-${x}">${x}</span>`).join(' ');
  const opt = (pairs, val) => pairs.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(val) ? 'selected' : ''}>${esc(l)}</option>`).join('');

  /** بناء حقل نموذج من المخطط */
  function fieldHTML(f, val) {
    const id = 'f_' + f.key.replace(/\W/g, '_');
    const req = f.required ? 'required' : '';
    const v = val ?? f.default ?? '';
    let input;
    switch (f.type) {
      case 'textarea':
        input = `<textarea class="textarea" id="${id}" name="${f.key}" rows="${f.rows || 4}" ${req} placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`; break;
      case 'markdown':
        input = `<div class="md-edit"><div class="md-tabs"><button type="button" class="active" data-mdt="w">كتابة</button><button type="button" data-mdt="p">معاينة</button><span class="muted small">يدعم: # عنوان، ## فرعي، - قائمة، 1. مرقمة، **غامق**، ==تمييز==، > ملاحظة</span></div>
          <textarea class="textarea mono" id="${id}" name="${f.key}" rows="${f.rows || 10}" ${req}>${esc(v)}</textarea><div class="prose md-prev" hidden></div></div>`; break;
      case 'select': {
        const options = typeof f.options === 'function' ? f.options() : f.options;
        input = `<select class="select" id="${id}" name="${f.key}" ${req}>${f.empty ? `<option value="">${esc(f.empty)}</option>` : ''}${opt(options, v)}</select>`; break;
      }
      case 'multiselect': {
        const options = typeof f.options === 'function' ? f.options() : f.options;
        const set = new Set(Array.isArray(v) ? v : []);
        input = `<div class="multi" data-multi="${f.key}"><input class="input multi-q" placeholder="بحث…"><div class="multi-list">${options.map(([ov, ol]) => `<label class="check"><input type="checkbox" value="${esc(ov)}" ${set.has(ov) ? 'checked' : ''}> <span>${esc(ol)}</span></label>`).join('')}</div></div>`; break;
      }
      case 'tags':
        input = `<input class="input" id="${id}" name="${f.key}" value="${esc(Array.isArray(v) ? v.join('، ') : v)}" placeholder="${esc(f.placeholder || 'افصل بين الوسوم بفاصلة')}">
          ${f.suggest ? `<div class="chips tag-suggest">${f.suggest().map((t) => `<button type="button" class="chip" data-addtag="${esc(t)}" data-target="${id}">+ ${esc(t)}</button>`).join('')}</div>` : ''}`; break;
      case 'checkbox':
        input = `<label class="check switch"><input type="checkbox" id="${id}" name="${f.key}" ${v ? 'checked' : ''}><span class="sw"></span> ${esc(f.checkLabel || 'مفعّل')}</label>`; break;
      case 'color':
        input = `<div class="row"><input type="color" id="${id}" name="${f.key}" value="${esc(v || '#7c5cff')}" style="width:64px"><div class="chips">${['#7c5cff', '#2563eb', '#0891b2', '#059669', '#d97706', '#ea580c', '#e11d48', '#db2777'].map((c) => `<button type="button" class="swatch" style="background:${c}" data-swatch="${c}" data-target="${id}"></button>`).join('')}</div></div>`; break;
      case 'upload': {
        // رابط الملف + زر رفع إلى Supabase Storage (يملأ الرابط تلقائياً بعد الرفع)
        const can = Store.canUpload();
        input = `<div class="upload-field">
          <input class="input ltr" type="url" id="${id}" name="${f.key}" value="${esc(v)}" placeholder="https://… (رابط Google Drive أو ملف منشور)">
          <label class="btn btn-ghost btn-sm ${can ? '' : 'disabled'}" title="${can ? 'رفع ملف من جهازك إلى Supabase Storage' : 'اربط Supabase في config.js لتفعيل الرفع'}">${icon('upload')} رفع ملف
            <input type="file" hidden data-upload="${id}" ${can ? '' : 'disabled'} accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.png,.jpg,.jpeg,.webp,.txt,.zip">
          </label>
        </div>
        <div class="upload-status" data-upload-status="${id}" hidden><span class="up-bar"><i></i></span><small></small></div>`;
        break;
      }
      case 'number':
        input = `<input class="input" type="number" id="${id}" name="${f.key}" value="${esc(v)}" ${f.min !== undefined ? `min="${f.min}"` : ''} ${f.max !== undefined ? `max="${f.max}"` : ''} ${req}>`; break;
      default:
        input = `<input class="input ${f.type === 'url' ? 'ltr' : ''}" type="${f.type || 'text'}" id="${id}" name="${f.key}" value="${esc(v)}" ${req} placeholder="${esc(f.placeholder || '')}" ${f.maxlength ? `maxlength="${f.maxlength}"` : ''}>`;
    }
    return `<div class="field ${f.full ? 'full' : ''}"><label for="${id}">${esc(f.label)}${f.required ? ' <span class="req">*</span>' : ''}</label>${input}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</div>`;
  }
  /** قراءة قيم النموذج حسب المخطط */
  function readForm(form, schema) {
    const out = {};
    schema.forEach((f) => {
      if (f.type === 'multiselect') { out[f.key] = $$(`[data-multi="${f.key}"] input[type=checkbox]:checked`, form).map((c) => c.value); return; }
      const el = form.elements[f.key]; if (!el) return;
      if (f.type === 'checkbox') out[f.key] = el.checked;
      else if (f.type === 'number') out[f.key] = el.value === '' ? '' : Number(el.value);
      else if (f.type === 'tags') out[f.key] = el.value.split(/[,،]/).map((s) => s.trim()).filter(Boolean);
      else out[f.key] = el.value.trim();
    });
    return out;
  }
  /** تفاعلات خاصة داخل النماذج: معاينة Markdown، اقتراح الوسوم، الألوان، بحث القوائم */
  function enhanceForm(root) {
    root.addEventListener('click', (e) => {
      const t = e.target;
      const mdt = t.closest('[data-mdt]');
      if (mdt) {
        const box = mdt.closest('.md-edit'); const ta = $('textarea', box); const pv = $('.md-prev', box);
        $$('[data-mdt]', box).forEach((b) => b.classList.toggle('active', b === mdt));
        const prev = mdt.dataset.mdt === 'p'; ta.hidden = prev; pv.hidden = !prev; if (prev) pv.innerHTML = md(ta.value) || '<p class="muted">لا محتوى</p>';
      }
      const at = t.closest('[data-addtag]');
      if (at) { const inp = $('#' + at.dataset.target); const cur = inp.value.split(/[,،]/).map((s) => s.trim()).filter(Boolean); if (!cur.includes(at.dataset.addtag)) cur.push(at.dataset.addtag); inp.value = cur.join('، '); }
      const sw = t.closest('[data-swatch]');
      if (sw) $('#' + sw.dataset.target).value = sw.dataset.swatch;
    });
    // رفع ملف إلى Supabase Storage ثم وضع رابطه العام في الحقل
    root.addEventListener('change', async (e) => {
      const up = e.target.closest('[data-upload]'); if (!up || !up.files[0]) return;
      const file = up.files[0]; const target = $('#' + up.dataset.upload, root);
      const box = $(`[data-upload-status="${up.dataset.upload}"]`, root); const bar = $('.up-bar i', box); const txt = $('small', box);
      box.hidden = false; box.classList.remove('err', 'done'); bar.style.width = '0%'; txt.textContent = 'جارٍ رفع ' + file.name + '…';
      const submit = root.closest('.modal') && root.closest('.modal').querySelector('[type="submit"], [data-save]');
      if (submit) submit.disabled = true;
      try {
        const r = await Store.uploadFile(file, { onProgress: (p) => { bar.style.width = Math.round(p * 100) + '%'; } });
        target.value = r.url; bar.style.width = '100%';
        box.classList.add('done'); txt.textContent = `تم الرفع (${(r.size / 1048576).toFixed(1)}MB) — احفظ السجل لنشره`;
        const title = root.querySelector('[name="title"]'); if (title && !title.value) title.value = file.name.replace(/\.[^.]+$/, '');
        log('رفع ملف: ' + file.name);
      } catch (err) { box.classList.add('err'); txt.textContent = 'فشل الرفع: ' + err.message; }
      finally { up.value = ''; if (submit) submit.disabled = false; }
    });
    root.addEventListener('input', (e) => {
      if (e.target.matches('.multi-q')) { const q = e.target.value.trim(); $$('.multi-list label', e.target.closest('.multi')).forEach((l) => { l.hidden = q && !l.textContent.includes(q); }); }
    });
  }

  /* ======================================================================
     4) محرك CRUD العام
     ======================================================================
     cfg: { path, title, icon, schema[], columns[], search[], filters[], defaults(), sort, orderable, describe(item) } */
  function crud(container, cfg) {
    const st = { q: '', filters: {} };
    const wrap = document.createElement('section');
    wrap.className = 'card crud';
    container.appendChild(wrap);

    function list() {
      let arr = getPath(cfg.path).map((it, idx) => ({ it, idx }));
      if (st.q) { const q = st.q.toLowerCase(); arr = arr.filter(({ it }) => (cfg.search || ['title']).some((k) => String(it[k] ?? '').toLowerCase().includes(q))); }
      Object.entries(st.filters).forEach(([k, v]) => { if (v && v !== 'all') arr = arr.filter(({ it }) => String(it[k]) === v); });
      if (cfg.sort && !cfg.orderable) arr.sort((a, b) => cfg.sort(a.it, b.it));
      return arr;
    }

    function render() {
      const all = getPath(cfg.path); const rows = list();
      wrap.innerHTML = `
        <div class="crud-head">
          <div class="card-title">${cfg.icon ? `<span class="title-ico">${cfg.icon}</span>` : ''} ${esc(cfg.title)} <span class="count">${all.length}</span></div>
          <div class="row wrap crud-tools">
            ${cfg.search ? `<div class="search-box"><span class="sb-i">${icon('search')}</span><input class="input input-sm" placeholder="بحث…" value="${esc(st.q)}" data-q></div>` : ''}
            ${(cfg.filters || []).map((f) => `<select class="select input-sm" data-filter="${f.key}">${opt([['all', f.label], ...(typeof f.options === 'function' ? f.options() : f.options)], st.filters[f.key] || 'all')}</select>`).join('')}
            <button class="btn btn-primary btn-sm" data-add>${icon('plus')} إضافة</button>
          </div>
        </div>
        ${cfg.note ? `<p class="crud-note">${cfg.note}</p>` : ''}
        <div class="table-wrap">
          <table class="tbl">
            <thead><tr>${cfg.orderable ? '<th class="w-ord"></th>' : ''}${cfg.columns.map((c) => `<th>${esc(c.label)}</th>`).join('')}<th class="w-act">إجراءات</th></tr></thead>
            <tbody>
              ${rows.map(({ it, idx }, i) => `<tr data-idx="${idx}">
                ${cfg.orderable ? `<td class="w-ord"><button class="icon-btn xs" data-up ${idx === 0 ? 'disabled' : ''} title="أعلى">▲</button><button class="icon-btn xs" data-down ${idx === all.length - 1 ? 'disabled' : ''} title="أسفل">▼</button></td>` : ''}
                ${cfg.columns.map((c) => `<td data-label="${esc(c.label)}">${c.render ? c.render(it) : esc(it[c.key])}</td>`).join('')}
                <td class="w-act"><div class="row">
                  <button class="icon-btn sm" data-edit title="تعديل">${icon('edit')}</button>
                  <button class="icon-btn sm" data-dup title="نسخ">${icon('copy')}</button>
                  <button class="icon-btn sm danger" data-del title="حذف">${icon('trash')}</button>
                </div></td>
              </tr>`).join('') || `<tr><td colspan="${cfg.columns.length + 2}" class="empty">${all.length ? 'لا نتائج مطابقة' : 'لا عناصر بعد — اضغط "إضافة"'}</td></tr>`}
            </tbody>
          </table>
        </div>`;
    }

    function openForm(idx) {
      const isNew = idx === undefined;
      const item = isNew ? (cfg.defaults ? cfg.defaults() : {}) : clone(getPath(cfg.path)[idx]);
      if (cfg.toForm) cfg.toForm(item);
      const m = openModal({
        title: `${isNew ? icon('plus') + ' إضافة' : icon('edit') + ' تعديل'} — ${esc(cfg.single || cfg.title)}`, size: cfg.size || 'lg',
        body: `<form class="form-grid" id="crudForm" novalidate>${cfg.schema.map((f) => fieldHTML(f, item[f.key])).join('')}</form>`,
        footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-save>${icon('check')} حفظ</button>`
      });
      const form = $('#crudForm', m.el);
      enhanceForm(form);
      const save = () => {
        const vals = readForm(form, cfg.schema);
        const missing = cfg.schema.filter((f) => f.required && (vals[f.key] === '' || vals[f.key] === undefined));
        if (missing.length) { toast('حقول مطلوبة: ' + missing.map((f) => f.label).join('، '), 'err'); const el = form.elements[missing[0].key]; el && el.focus(); return; }
        if (cfg.validate) { const err = cfg.validate(vals, item); if (err) { toast(err, 'err'); return; } }
        const arr = getPath(cfg.path);
        const merged = Object.assign({}, item, vals);
        if (cfg.fromForm) cfg.fromForm(merged);
        if (isNew) { merged.id = merged.id || uid(cfg.idPrefix || 'x'); cfg.prepend ? arr.unshift(merged) : arr.push(merged); }
        else arr[idx] = merged;
        commit(`${isNew ? 'إضافة' : 'تعديل'} ${cfg.single || cfg.title}: ${merged.title || merged.name || merged.en || merged.id}`);
        toast(isNew ? 'تمت الإضافة ✓' : 'تم حفظ التعديلات ✓');
        m.close(); render(); cfg.onChange && cfg.onChange();
      };
      m.el.querySelector('[data-save]').addEventListener('click', save);
      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
      form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(); });
    }

    wrap.addEventListener('input', debounce((e) => { if (e.target.matches('[data-q]')) { st.q = e.target.value; render(); const i = $('[data-q]', wrap); i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 200));
    wrap.addEventListener('change', (e) => { const f = e.target.closest('[data-filter]'); if (f) { st.filters[f.dataset.filter] = f.value; render(); } });
    wrap.addEventListener('click', async (e) => {
      const t = e.target; const tr = t.closest('tr[data-idx]'); const idx = tr ? +tr.dataset.idx : undefined;
      if (t.closest('[data-add]')) return openForm();
      if (tr && t.closest('[data-edit]')) return openForm(idx);
      if (tr && t.closest('[data-dup]')) {
        const arr = getPath(cfg.path); const copy = clone(arr[idx]); copy.id = uid(cfg.idPrefix || 'x');
        if (copy.title) copy.title += ' (نسخة)'; arr.splice(idx + 1, 0, copy); commit('نسخ عنصر في ' + cfg.title); render(); toast('تم إنشاء نسخة'); return;
      }
      if (tr && t.closest('[data-del]')) {
        const it = getPath(cfg.path)[idx];
        if (await confirmDialog(`حذف "${it.title || it.name || it.en || it.text || 'العنصر'}"؟ لا يمكن التراجع.`, { okText: 'حذف' })) {
          getPath(cfg.path).splice(idx, 1); commit('حذف من ' + cfg.title); render(); toast('تم الحذف'); cfg.onChange && cfg.onChange();
        }
        return;
      }
      if (tr && (t.closest('[data-up]') || t.closest('[data-down]'))) {
        const arr = getPath(cfg.path); const j = idx + (t.closest('[data-up]') ? -1 : 1);
        if (j < 0 || j >= arr.length) return;
        [arr[idx], arr[j]] = [arr[j], arr[idx]]; commit(); render();
      }
    });
    render();
    return { render };
  }

  /* ======================================================================
     5) الصفحات
     ====================================================================== */
  const PAGES = [
    { id: 'overview', label: 'نظرة عامة', ic: 'grid', sub: 'ملخص سريع لمحتوى المنصة' },
    { group: 'المحتوى اليومي' },
    { id: 'pulse', label: 'نبض اليوم', ic: 'activity', sub: 'ملخص اليوم، الدروس، ما فات الغائبين، والتنبيهات' },
    { id: 'stories', label: 'كبسولة الصباح', ic: 'sparkles', sub: 'القصص الصباحية ومصطلحات IB اليومية' },
    { group: 'الأكاديمي' },
    { id: 'timetable', label: 'الجدول الدراسي', ic: 'calendar', sub: 'حصص الأيام لكل شعبة، الفترات الزمنية، والشُّعب' },
    { id: 'vault', label: 'خزنة الملفات', ic: 'folder', sub: 'الملخصات وأوراق العمل ونماذج الحل' },
    { id: 'countdown', label: 'العد والتقييمات', ic: 'clock', sub: 'محطات العام الدراسي والتقييمات التي تغذي رادار الضغط' },
    { id: 'subjects', label: 'المواد والمعايير', ic: 'book', sub: 'المواد الدراسية وأسماء المعايير A–D' },
    { group: 'الحياة المدرسية' },
    { id: 'events', label: 'الفعاليات', ic: 'calendar', sub: 'الرحلات والمبادرات وأنشطة مجلس الطلبة' },
    { id: 'achievements', label: 'الإنجازات', ic: 'trophy', sub: 'جدار الإنجازات ومعرض الصور' },
    { group: 'أدوات IB' },
    { id: 'wisdom', label: 'أخطاء الأبطال', ic: 'bulb', sub: 'بطاقات Wall of Wisdom' },
    { id: 'sos', label: 'وضع الإنقاذ SOS', ic: 'lifebuoy', sub: 'أهم الأفكار والأخطاء الشائعة لكل مادة' },
    { group: 'النظام' },
    { id: 'settings', label: 'الإعدادات والبيانات', ic: 'settings', sub: 'الإعلانات، كلمة المرور، التصدير والاستيراد، والربط السحابي' }
  ];

  function renderNav() {
    $('#sbNav').innerHTML = PAGES.map((p) => p.group ? `<span class="sb-group">${esc(p.group)}</span>` :
      `<a href="#${p.id}" class="${p.id === page ? 'active' : ''}">${icon(p.ic)} <span>${esc(p.label)}</span>${p.id === 'pulse' ? `<span class="sb-badge">${(D.pulse.alerts || []).length}</span>` : ''}</a>`).join('');
  }
  function go() {
    page = location.hash.replace('#', '') || 'overview';
    const p = PAGES.find((x) => x.id === page) || PAGES[0]; page = p.id;
    renderNav();
    $('#pageTitle').textContent = p.label; $('#pageSub').textContent = p.sub;
    const host = $('#page'); host.innerHTML = ''; host.classList.remove('enter'); void host.offsetWidth; host.classList.add('enter');
    ({ overview: pgOverview, pulse: pgPulse, stories: pgStories, timetable: pgTimetable, vault: pgVault, countdown: pgCountdown, subjects: pgSubjects, events: pgEvents, achievements: pgAchievements, wisdom: pgWisdom, sos: pgSOS, settings: pgSettings }[page])(host);
    $('#sidebar').classList.remove('open');
    window.scrollTo(0, 0);
  }

  /* ---------- نظرة عامة ---------- */
  function pgOverview(host) {
    const now = new Date();
    const next = D.countdown.map((c) => ({ ...c, d: parseDate(c.start) })).filter((c) => parseDate(c.end || c.start, true) >= now).sort((a, b) => a.d - b.d)[0];
    const upcomingA = D.assessments.filter((a) => parseDate(a.date) >= MYP.startOfDay(now)).length;
    const logs = JSON.parse(localStorage.getItem(K.log) || '[]');
    const stats = [
      ['folder', 'ملفات الخزنة', D.files.length, 'vault', '#7c5cff'], ['calendar', 'الفعاليات', D.events.length, 'events', '#0ea5e9'],
      ['target', 'تقييمات قادمة', upcomingA, 'countdown', '#f43f5e'], ['bulb', 'أخطاء الأبطال', D.wisdom.length, 'wisdom', '#f59e0b'],
      ['trophy', 'الإنجازات', D.achievements.length, 'achievements', '#10b981'], ['sparkles', 'القصص والمصطلحات', D.stories.length + D.terms.length, 'stories', '#db2777']
    ];
    host.innerHTML = `
      <div class="stats">${stats.map(([ic, l, v, to, c]) => `<a class="stat-card card" href="#${to}" style="--c:${c}"><span class="sc-ico">${icon(ic)}</span><b class="en">${v}</b><small>${l}</small></a>`).join('')}</div>
      <div class="ov-grid">
        <div class="card">
          <div class="card-title" style="margin-bottom:12px">${icon('zap')} إجراءات سريعة</div>
          <div class="quick-actions">
            <a href="#pulse" class="qa">📰 تحديث نبض اليوم</a>
            <a href="#vault" class="qa">📄 رفع ملخص جديد</a>
            <a href="#countdown" class="qa">⏰ إضافة تقييم</a>
            <a href="#events" class="qa">🎉 إضافة فعالية</a>
            <a href="#stories" class="qa">☀️ قصة صباحية</a>
            <a href="#settings" class="qa">💾 نسخة احتياطية</a>
          </div>
          <hr class="divider">
          <div class="row wrap">
            <span class="muted small">نبض اليوم الحالي: <b>${D.pulse.date ? fmtDate(D.pulse.date) : '—'}</b> (${D.pulse.date ? relDay(D.pulse.date) : ''})</span>
            <span class="spacer"></span>
            <span class="muted small">آخر تعديل: <b>${D.meta && D.meta.updatedAt ? new Date(D.meta.updatedAt).toLocaleString('ar-BH-u-nu-latn') : '—'}</b></span>
          </div>
        </div>
        <div class="card">
          <div class="card-title" style="margin-bottom:12px">${icon('clock')} المحطة القادمة</div>
          ${next ? `<div class="next-ms"><span>${next.emoji || '⏳'}</span><div><b>${esc(next.title)}</b><small class="muted">${fmtDate(next.start, { day: 'numeric', month: 'long', year: 'numeric' })} · ${relDay(next.start)}</small></div></div>` : '<p class="muted">لا محطات.</p>'}
          <hr class="divider">
          <div class="card-title" style="margin-bottom:8px">${icon('database')} مصدر البيانات</div>
          <p class="muted small">${esc(Store.adapter().label)} ${!Store.isCloud() ? '— يمكنك الربط بـ Supabase أو Google Sheets من config.js' : ''}</p>
        </div>
        <div class="card ov-log">
          <div class="card-title" style="margin-bottom:12px">${icon('list')} سجل التعديلات</div>
          <ul class="log">${logs.slice(0, 12).map((l) => `<li><span>${esc(l.msg)}</span><small class="muted">${new Date(l.t).toLocaleString('ar-BH-u-nu-latn', { dateStyle: 'short', timeStyle: 'short' })}</small></li>`).join('') || '<li class="muted">لا تعديلات بعد.</li>'}</ul>
        </div>
      </div>`;
  }

  /* ---------- نبض اليوم ---------- */
  function pgPulse(host) {
    const P = D.pulse;
    const head = document.createElement('section'); head.className = 'card';
    head.innerHTML = `
      <div class="card-title" style="margin-bottom:14px">${icon('activity')} بطاقة اليوم الرئيسية</div>
      <form class="form-grid" id="pulseForm">
        ${fieldHTML({ key: 'date', label: 'تاريخ اليوم الدراسي', type: 'date', required: true }, P.date)}
        ${fieldHTML({ key: 'mood', label: 'رمز مزاج اليوم', placeholder: '🔥', maxlength: 4, hint: 'إيموجي يظهر بجانب العنوان' }, P.mood)}
        ${fieldHTML({ key: 'headline', label: 'ملخص اليوم (العنوان الرئيسي)', type: 'textarea', rows: 3, full: true, required: true }, P.headline)}
      </form>
      <div class="row" style="margin-top:12px">
        <button class="btn btn-ghost btn-sm" id="pulseToday">${icon('calendar')} اجعله تاريخ اليوم</button>
        <span class="spacer"></span>
        <button class="btn btn-primary" id="pulseSave">${icon('check')} حفظ البطاقة</button>
      </div>`;
    host.appendChild(head);
    $('#pulseToday').onclick = () => { $('#pulseForm').elements.date.value = toISODate(new Date()); };
    $('#pulseSave').onclick = () => {
      const f = $('#pulseForm');
      if (!f.elements.date.value || !f.elements.headline.value.trim()) { toast('التاريخ والملخص مطلوبان', 'err'); return; }
      Object.assign(D.pulse, { date: f.elements.date.value, mood: f.elements.mood.value.trim(), headline: f.elements.headline.value.trim() });
      commit('تحديث بطاقة نبض اليوم'); toast('تم حفظ بطاقة اليوم ✓');
    };

    const periodOpts = () => D.periods.filter((p) => p.kind === 'class').map((p) => [p.label, `${p.label} (${p.start})`]);
    crud(host, {
      path: 'pulse.lessons', title: 'الدروس المشروحة وما فات الغائبين', single: 'درس', icon: '📚', idPrefix: 'l', orderable: true,
      note: 'كل درس يظهر في "الملخص" وفي تبويب "ما فاتك" مع الواجب ونصيحة التعويض وأزرار الملفات والمهام المرتبطة.',
      search: ['title', 'summary'],
      defaults: () => ({ subject: D.subjects[0].id, period: 'الحصة 1', section: 'all', fileIds: [] }),
      schema: [
        { key: 'subject', label: 'المادة', type: 'select', options: () => subjOpts(), required: true },
        { key: 'period', label: 'الحصة', type: 'select', options: periodOpts },
        { key: 'title', label: 'عنوان الدرس', required: true, full: true },
        { key: 'summary', label: 'ملخص ما تم شرحه', type: 'textarea', full: true, required: true },
        { key: 'homework', label: 'الواجب', full: true },
        { key: 'catchup', label: 'نصيحة للطالب الغائب', type: 'textarea', rows: 2, full: true },
        { key: 'fileIds', label: 'ملفات مرتبطة من الخزنة', type: 'multiselect', options: () => D.files.map((f) => [f.id, `${subjName(f.subject)} · ${f.title}`]), full: true },
        { key: 'assessmentId', label: 'مهمة/تقييم مرتبط', type: 'select', empty: '— بدون —', options: () => D.assessments.map((a) => [a.id, `${a.date} · ${a.title}`]) },
        { key: 'section', label: 'الشعبة', type: 'select', options: sectionOpts }
      ],
      columns: [
        { label: 'المادة', render: (l) => subjChip(l.subject) },
        { label: 'الحصة', key: 'period' },
        { label: 'الدرس', render: (l) => `<b>${esc(l.title)}</b><div class="muted small clamp">${esc(l.summary)}</div>` },
        { label: 'روابط', render: (l) => `<span class="muted small">${(l.fileIds || []).length} ملف${l.assessmentId ? ' · مهمة' : ''}</span>` }
      ]
    });

    crud(host, {
      path: 'pulse.alerts', title: 'تنبيهات المعلمين', single: 'تنبيه', icon: '🔔', idPrefix: 'al', orderable: true, size: 'md',
      search: ['text', 'from'], onChange: renderNav,
      defaults: () => ({ level: 'info' }),
      schema: [
        { key: 'level', label: 'المستوى', type: 'select', options: [['urgent', '🔴 عاجل'], ['info', '🔵 معلومة'], ['success', '🟢 تهنئة']] },
        { key: 'from', label: 'المرسل', required: true, placeholder: 'أ. ... / إدارة المدرسة' },
        { key: 'subject', label: 'المادة (اختياري)', type: 'select', empty: '— عام —', options: () => subjOpts() },
        { key: 'text', label: 'نص التنبيه', type: 'textarea', full: true, required: true }
      ],
      columns: [
        { label: 'المستوى', render: (a) => `<span class="badge ${{ urgent: 'danger', info: 'info', success: 'ok' }[a.level]}">${{ urgent: 'عاجل', info: 'معلومة', success: 'تهنئة' }[a.level]}</span>` },
        { label: 'المرسل', key: 'from' },
        { label: 'النص', render: (a) => `<span class="clamp">${esc(a.text)}</span>` }
      ]
    });
  }

  /* ---------- القصص والمصطلحات ---------- */
  function pgStories(host) {
    const info = document.createElement('div'); info.className = 'card info-card';
    info.innerHTML = `<b>💡 كيف تعمل الكبسولة؟</b><p class="muted">تُولَّد تلقائياً قصص: <b>جدول اليوم</b>، <b>التسليمات القريبة</b>، <b>مصطلح IB اليومي</b> (يتبدل يومياً من القائمة أدناه)، و<b>أقرب محطة عد تنازلي</b>. ثم تُضاف القصص المخصصة التالية بالترتيب.</p>`;
    host.appendChild(info);
    crud(host, {
      path: 'stories', title: 'القصص المخصصة', single: 'قصة', icon: '☀️', idPrefix: 's', orderable: true, size: 'md',
      search: ['title', 'body'], defaults: () => ({ emoji: '✨', color: '#7c5cff', active: true }),
      schema: [
        { key: 'emoji', label: 'الإيموجي', maxlength: 4, required: true },
        { key: 'title', label: 'العنوان', required: true },
        { key: 'body', label: 'النص', type: 'textarea', full: true, required: true },
        { key: 'color', label: 'لون الخلفية', type: 'color' },
        { key: 'active', label: 'الحالة', type: 'checkbox', checkLabel: 'تظهر للطلاب' }
      ],
      columns: [
        { label: '', render: (s) => `<span class="emoji-cell" style="background:${s.color}">${esc(s.emoji)}</span>` },
        { label: 'العنوان', render: (s) => `<b>${esc(s.title)}</b><div class="muted small clamp">${esc(s.body)}</div>` },
        { label: 'الحالة', render: (s) => s.active !== false ? '<span class="badge ok">ظاهرة</span>' : '<span class="badge">مخفية</span>' }
      ]
    });
    crud(host, {
      path: 'terms', title: 'مصطلحات IB اليومية', single: 'مصطلح', icon: '💡', idPrefix: 't', size: 'md',
      search: ['en', 'ar', 'def'],
      schema: [
        { key: 'en', label: 'المصطلح بالإنجليزية', required: true },
        { key: 'ar', label: 'المصطلح بالعربية', required: true },
        { key: 'def', label: 'التعريف المبسط', type: 'textarea', full: true, required: true },
        { key: 'example', label: 'مثال', type: 'textarea', rows: 2, full: true }
      ],
      columns: [
        { label: 'المصطلح', render: (t) => `<b class="en">${esc(t.en)}</b><div>${esc(t.ar)}</div>` },
        { label: 'التعريف', render: (t) => `<span class="clamp">${esc(t.def)}</span>` }
      ]
    });
  }

  /* ---------- الجدول الدراسي ---------- */
  let ttSection = null;
  function pgTimetable(host) {
    ttSection = ttSection && D.sections.find((s) => s.id === ttSection) ? ttSection : (D.sections[0] || {}).id;
    const grid = document.createElement('section'); grid.className = 'card';
    host.appendChild(grid);
    const drawGrid = () => {
      const cps = D.periods.filter((p) => p.kind === 'class');
      if (!D.timetable[ttSection]) D.timetable[ttSection] = {};
      const T = D.timetable[ttSection];
      grid.innerHTML = `
        <div class="crud-head">
          <div class="card-title"><span class="title-ico">🗓️</span> محرر الجدول الأسبوعي</div>
          <div class="row wrap crud-tools">
            <select class="select input-sm" id="ttSec">${opt(D.sections.map((s) => [s.id, `${s.myp} — ${s.name}`]), ttSection)}</select>
            <select class="select input-sm" id="ttCopyFrom"><option value="">نسخ الجدول من شعبة…</option>${opt(D.sections.filter((s) => s.id !== ttSection).map((s) => [s.id, s.name]), '')}</select>
            <button class="btn btn-ghost btn-sm" id="ttClear">${icon('trash')} تفريغ</button>
          </div>
        </div>
        <p class="crud-note">اختر المادة من القائمة في كل خانة (يُحفظ فوراً). اضغط ${icon('edit')} لتحديد معلم أو قاعة مختلفة عن الافتراضي للمادة.</p>
        <div class="table-wrap">
          <table class="tbl tt-edit">
            <thead><tr><th>الحصة</th>${[0, 1, 2, 3, 4].map((d) => `<th>${DAY_NAMES[d]}</th>`).join('')}</tr></thead>
            <tbody>${cps.map((p, i) => `<tr><th><b>${esc(p.label)}</b><small class="muted en">${p.start}–${p.end}</small></th>${[0, 1, 2, 3, 4].map((d) => {
              const c = (T[d] || [])[i] || {}; const s = D.subjects.find((x) => x.id === c.subject);
              return `<td><div class="tt-slot" style="--c:${s ? s.color : 'transparent'}"><select class="select input-sm" data-slot="${d}-${i}">${`<option value="">— فارغة —</option>` + opt(subjOpts(), c.subject || '')}</select>
                <button class="icon-btn xs" data-slotedit="${d}-${i}" title="المعلم والقاعة">${icon('edit')}</button></div>
                ${c.teacher || c.room ? `<small class="muted slot-meta">${esc([c.teacher, c.room].filter(Boolean).join(' · '))}</small>` : ''}</td>`;
            }).join('')}</tr>`).join('')}</tbody>
          </table>
        </div>`;
    };
    drawGrid();
    const setCell = (d, i, patch) => {
      const T = D.timetable[ttSection]; T[d] = T[d] || [];
      const cps = D.periods.filter((p) => p.kind === 'class');
      while (T[d].length < cps.length) T[d].push({ subject: '', teacher: '', room: '' });
      T[d][i] = Object.assign({ subject: '', teacher: '', room: '' }, T[d][i], patch);
    };
    grid.addEventListener('change', (e) => {
      const t = e.target;
      if (t.id === 'ttSec') { ttSection = t.value; return drawGrid(); }
      if (t.id === 'ttCopyFrom' && t.value) {
        D.timetable[ttSection] = clone(D.timetable[t.value] || {}); commit(`نسخ جدول ${t.value} إلى ${ttSection}`); toast('تم نسخ الجدول'); return drawGrid();
      }
      if (t.dataset.slot) { const [d, i] = t.dataset.slot.split('-').map(Number); setCell(d, i, { subject: t.value }); commit(); drawGrid(); }
    });
    grid.addEventListener('click', async (e) => {
      if (e.target.closest('#ttClear')) { if (await confirmDialog('تفريغ جدول هذه الشعبة بالكامل؟')) { D.timetable[ttSection] = {}; commit('تفريغ جدول ' + ttSection); drawGrid(); } return; }
      const b = e.target.closest('[data-slotedit]'); if (!b) return;
      const [d, i] = b.dataset.slotedit.split('-').map(Number);
      const c = ((D.timetable[ttSection][d] || [])[i]) || {};
      const s = D.subjects.find((x) => x.id === c.subject) || {};
      const m = openModal({
        title: `${icon('edit')} ${DAY_NAMES[d]} — ${D.periods.filter((p) => p.kind === 'class')[i].label}`, size: 'sm',
        body: `<form class="form-grid" id="slotForm">${fieldHTML({ key: 'subject', label: 'المادة', type: 'select', empty: '— فارغة —', options: () => subjOpts(), full: true }, c.subject)}
          ${fieldHTML({ key: 'teacher', label: 'المعلم', placeholder: s.teacher || 'افتراضي المادة', full: true }, c.teacher)}
          ${fieldHTML({ key: 'room', label: 'القاعة', placeholder: s.room || 'فصل الشعبة', full: true }, c.room)}</form>`,
        footer: `<button class="btn btn-ghost" data-close>إلغاء</button><button class="btn btn-primary" data-ok>${icon('check')} حفظ</button>`
      });
      m.el.querySelector('[data-ok]').onclick = () => { const f = $('#slotForm', m.el).elements; setCell(d, i, { subject: f.subject.value, teacher: f.teacher.value.trim(), room: f.room.value.trim() }); commit('تعديل خانة في الجدول'); m.close(); drawGrid(); };
    });

    crud(host, {
      path: 'periods', title: 'الفترات الزمنية لليوم الدراسي', single: 'فترة', icon: '⏱️', idPrefix: 'p', orderable: true, size: 'md',
      note: 'رتّب الفترات زمنياً. الحصص (class) هي التي تظهر في الجدول؛ الاستراحات والطابور تظهر كفواصل.',
      defaults: () => ({ kind: 'class', start: '07:15', end: '08:00' }), onChange: drawGrid,
      schema: [
        { key: 'label', label: 'الاسم', required: true },
        { key: 'kind', label: 'النوع', type: 'select', options: [['class', 'حصة'], ['break', 'استراحة'], ['assembly', 'طابور/نشاط']] },
        { key: 'start', label: 'البداية', type: 'time', required: true },
        { key: 'end', label: 'النهاية', type: 'time', required: true }
      ],
      validate: (v) => v.start >= v.end ? 'وقت النهاية يجب أن يكون بعد البداية' : null,
      columns: [
        { label: 'الفترة', render: (p) => `<b>${esc(p.label)}</b>` },
        { label: 'النوع', render: (p) => ({ class: '<span class="badge accent">حصة</span>', break: '<span class="badge">استراحة</span>', assembly: '<span class="badge info">طابور</span>' }[p.kind]) },
        { label: 'الوقت', render: (p) => `<span class="en">${p.start} – ${p.end}</span>` }
      ]
    });
    crud(host, {
      path: 'sections', title: 'الشُّعب الدراسية', single: 'شعبة', icon: '👥', size: 'md',
      defaults: () => ({ level: 'transfer', myp: 'MYP 1' }),
      note: 'معرّف الشعبة يُستخدم لربط الجدول والتقييمات. "مستوى الامتحانات" يحدد محطات العد التنازلي الخاصة بالشعبة.',
      schema: [
        { key: 'id', label: 'معرّف قصير (مثل 8C)', required: true, hint: 'لا تغيّره بعد الإنشاء حتى لا ينفصل الجدول' },
        { key: 'name', label: 'اسم الشعبة', required: true },
        { key: 'myp', label: 'سنة MYP', type: 'select', options: ['MYP 1', 'MYP 2', 'MYP 3', 'MYP 4', 'MYP 5'].map((x) => [x, x]) },
        { key: 'level', label: 'مستوى الامتحانات', type: 'select', options: [['transfer', 'صفوف النقل'], ['prep3', 'الشهادة الإعدادية (الثالث)'], ['secondary', 'المرحلة الثانوية']] },
        { key: 'homeroom', label: 'الفصل الأساسي' }
      ],
      validate: (v, old) => (v.id !== old.id && D.sections.some((s) => s.id === v.id)) ? 'هذا المعرّف مستخدم مسبقاً' : null,
      columns: [{ label: 'المعرّف', render: (s) => `<b class="en">${esc(s.id)}</b>` }, { label: 'الاسم', key: 'name' }, { label: 'MYP', key: 'myp' }, { label: 'الفصل', key: 'homeroom' }],
      onChange: drawGrid
    });
  }

  /* ---------- خزنة الملفات ---------- */
  function pgVault(host) {
    const allTags = () => [...new Set(['جاهز للطباعة A4', 'مراجعة نهائية', 'مهم للاختبار', 'تفاعلي', ...D.files.flatMap((f) => f.tags || [])])];
    crud(host, {
      path: 'files', title: 'الملفات والملخصات', single: 'ملف', icon: '📁', idPrefix: 'f', size: 'xl', prepend: true,
      search: ['title', 'unit', 'content'],
      filters: [
        { key: 'subject', label: 'كل المواد', options: () => subjOpts() },
        { key: 'criterion', label: 'كل المعايير', options: IB.criteria.map((c) => [c, 'المعيار ' + c]) },
        { key: 'type', label: 'كل الأنواع', options: ['ملخص', 'ورقة عمل', 'نموذج حل', 'مراجعة'].map((x) => [x, x]) }
      ],
      sort: (a, b) => (b.date || '').localeCompare(a.date || ''),
      defaults: () => ({ subject: D.subjects[0].id, criterion: 'A', type: 'ملخص', date: toISODate(new Date()), tags: [] }),
      schema: [
        { key: 'title', label: 'عنوان الملف', required: true, full: true },
        { key: 'subject', label: 'المادة (مجموعة IB)', type: 'select', options: () => subjOpts(), required: true },
        { key: 'unit', label: 'الوحدة', required: true, placeholder: 'الوحدة 3: …', hint: 'استخدم الاسم نفسه للملفات في نفس الوحدة' },
        { key: 'criterion', label: 'المعيار', type: 'select', options: IB.criteria.map((c) => [c, 'المعيار ' + c]) },
        { key: 'type', label: 'نوع الملف', type: 'select', options: ['ملخص', 'ورقة عمل', 'نموذج حل', 'مراجعة'].map((x) => [x, x]) },
        { key: 'date', label: 'تاريخ النشر', type: 'date' },
        { key: 'tags', label: 'الوسوم', type: 'tags', suggest: allTags },
        { key: 'url', label: 'الملف: ارفعه أو ألصق رابطاً (Google Drive / PDF / OneDrive)', type: 'upload', full: true, hint: 'الملفات المرفوعة تُحفظ في Supabase Storage ويفتحها أي طالب من أي جهاز. روابط Google Drive بصيغة /view تُعرض كمعاينة داخل الموقع.' },
        { key: 'content', label: 'نص الملخص للمعاينة السريعة', type: 'markdown', full: true }
      ],
      columns: [
        { label: 'الملف', render: (f) => `<b>${esc(f.title)}</b><div class="muted small">${esc(f.unit)}</div>` },
        { label: 'المادة', render: (f) => subjChip(f.subject) },
        { label: 'المعيار', render: (f) => critBadge(f.criterion) },
        { label: 'النوع', render: (f) => `<span class="badge">${esc(f.type)}</span>` },
        { label: 'المصدر', render: (f) => `${f.url ? '<span class="badge info">رابط</span>' : ''} ${f.content ? '<span class="badge accent">نص</span>' : ''}` },
        { label: 'التاريخ', render: (f) => `<span class="muted small">${f.date ? fmtShort(f.date) : ''}</span>` }
      ]
    });
  }

  /* ---------- العد التنازلي والتقييمات ---------- */
  function pgCountdown(host) {
    crud(host, {
      path: 'assessments', title: 'التقييمات والاختبارات (رادار الضغط)', single: 'تقييم', icon: '🎯', idPrefix: 'as',
      note: 'كل تقييم يغذي "رادار الضغط الدراسي" و"التسليمات القادمة". فعّل "إظهار في العد التنازلي" ليظهر كمحطة مخصصة في العداد.',
      search: ['title', 'notes'],
      filters: [{ key: 'subject', label: 'كل المواد', options: () => subjOpts() }, { key: 'kind', label: 'كل الأنواع', options: [['summative', 'ختامي'], ['formative', 'تكويني'], ['quiz', 'اختبار قصير'], ['project', 'مشروع']] }],
      sort: (a, b) => a.date.localeCompare(b.date),
      defaults: () => ({ subject: D.subjects[0].id, kind: 'summative', criteria: 'A', weight: 3, section: 'all', date: toISODate(MYP.addDays(new Date(), 7)), countdown: false }),
      schema: [
        { key: 'title', label: 'عنوان التقييم', required: true, full: true },
        { key: 'subject', label: 'المادة', type: 'select', options: () => subjOpts(), required: true },
        { key: 'date', label: 'التاريخ', type: 'date', required: true },
        { key: 'kind', label: 'النوع', type: 'select', options: [['summative', 'تقييم ختامي'], ['formative', 'تقييم تكويني'], ['quiz', 'اختبار قصير'], ['project', 'مشروع']] },
        { key: 'weight', label: 'وزن الضغط (1–3)', type: 'number', min: 1, max: 3, hint: '3 = ختامي ثقيل، 1 = خفيف' },
        { key: 'criteria', label: 'المعايير', placeholder: 'A, B', hint: 'افصل بفاصلة' },
        { key: 'section', label: 'الشعبة', type: 'select', options: sectionOpts },
        { key: 'countdown', label: 'العد التنازلي', type: 'checkbox', checkLabel: 'إظهار في العد التنازلي' },
        { key: 'notes', label: 'ملاحظات للطلاب', type: 'textarea', rows: 2, full: true }
      ],
      columns: [
        { label: 'التاريخ', render: (a) => `<b class="en">${a.date}</b><div class="muted small">${relDay(a.date)}</div>` },
        { label: 'التقييم', render: (a) => `<b>${esc(a.title)}</b>` },
        { label: 'المادة', render: (a) => subjChip(a.subject) },
        { label: 'المعايير', render: (a) => critBadge(a.criteria) },
        { label: 'الوزن', render: (a) => `<span class="weight w${a.weight}">${'●'.repeat(a.weight || 1)}</span>` },
        { label: 'عداد', render: (a) => a.countdown ? '⏳' : '' }
      ]
    });
    crud(host, {
      path: 'countdown', title: 'محطات العام الدراسي', single: 'محطة', icon: '⏳', idPrefix: 'c', size: 'md',
      search: ['title'], sort: (a, b) => a.start.localeCompare(b.start),
      filters: [{ key: 'type', label: 'كل الأنواع', options: [['holiday', 'إجازة'], ['exam', 'امتحانات'], ['milestone', 'محطة'], ['custom', 'مخصص']] }],
      defaults: () => ({ type: 'custom', audience: 'all', emoji: '📌' }),
      schema: [
        { key: 'title', label: 'العنوان', required: true, full: true },
        { key: 'start', label: 'تاريخ البداية', type: 'date', required: true },
        { key: 'end', label: 'تاريخ النهاية', type: 'date', hint: 'اتركه فارغاً ليوم واحد' },
        { key: 'type', label: 'النوع', type: 'select', options: [['holiday', 'إجازة'], ['exam', 'امتحانات'], ['milestone', 'محطة'], ['custom', 'تقييم/مخصص']] },
        { key: 'audience', label: 'الفئة المستهدفة', type: 'select', options: [['all', 'الجميع'], ['transfer', 'صفوف النقل'], ['prep3', 'الثالث الإعدادي'], ['secondary', 'المرحلة الثانوية']] },
        { key: 'emoji', label: 'الإيموجي', maxlength: 4 }
      ],
      validate: (v) => (v.end && v.end < v.start) ? 'تاريخ النهاية قبل البداية' : null,
      columns: [
        { label: '', render: (c) => `<span style="font-size:1.3rem">${esc(c.emoji || '')}</span>` },
        { label: 'المحطة', render: (c) => `<b>${esc(c.title)}</b>` },
        { label: 'التاريخ', render: (c) => `<span class="en small">${c.start}${c.end && c.end !== c.start ? ' → ' + c.end : ''}</span>` },
        { label: 'النوع', render: (c) => `<span class="badge ${{ holiday: 'ok', exam: 'danger', milestone: 'info', custom: 'accent' }[c.type]}">${{ holiday: 'إجازة', exam: 'امتحانات', milestone: 'محطة', custom: 'مخصص' }[c.type]}</span>` },
        { label: 'الفئة', render: (c) => `<span class="muted small">${{ all: 'الجميع', transfer: 'النقل', prep3: 'الثالث', secondary: 'الثانوي' }[c.audience]}</span>` }
      ]
    });
    const yr = document.createElement('section'); yr.className = 'card';
    yr.innerHTML = `<div class="card-title" style="margin-bottom:12px">📏 حدود العام الدراسي (لشريط التقدم)</div>
      <form class="form-grid" id="yrForm">${fieldHTML({ key: 'yearStart', label: 'أول يوم دراسي', type: 'date' }, D.settings.yearStart)}${fieldHTML({ key: 'yearEnd', label: 'آخر يوم دراسي', type: 'date' }, D.settings.yearEnd)}</form>
      <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn btn-primary btn-sm" id="yrSave">${icon('check')} حفظ</button></div>`;
    host.appendChild(yr);
    $('#yrSave').onclick = () => { const f = $('#yrForm').elements; D.settings.yearStart = f.yearStart.value; D.settings.yearEnd = f.yearEnd.value; commit('تحديث حدود العام الدراسي'); toast('تم الحفظ ✓'); };
  }

  /* ---------- المواد ---------- */
  function pgSubjects(host) {
    crud(host, {
      path: 'subjects', title: 'المواد الدراسية', single: 'مادة', icon: '📘', orderable: true,
      note: 'يُستخدم "المعرّف" لربط الملفات والجدول والتقييمات — لا تغيّره لمادة لها محتوى.',
      defaults: () => ({ color: '#7c5cff', icon: '📘', criteria: {} }),
      schema: [
        { key: 'id', label: 'المعرّف (بالإنجليزية)', required: true, placeholder: 'chemistry' },
        { key: 'name', label: 'اسم المادة', required: true },
        { key: 'en', label: 'الاسم في IB (إنجليزي)' },
        { key: 'group', label: 'المجموعة' },
        { key: 'icon', label: 'الأيقونة', maxlength: 4 },
        { key: 'color', label: 'اللون', type: 'color' },
        { key: 'teacher', label: 'المعلم الافتراضي' },
        { key: 'room', label: 'القاعة الافتراضية', hint: 'فارغ = فصل الشعبة' },
        { key: 'critA', label: 'اسم المعيار A' }, { key: 'critB', label: 'اسم المعيار B' },
        { key: 'critC', label: 'اسم المعيار C' }, { key: 'critD', label: 'اسم المعيار D' }
      ],
      toForm: (s) => { IB.criteria.forEach((c) => { s['crit' + c] = (s.criteria || {})[c] || ''; }); },
      fromForm: (s) => {
        s.criteria = { A: s.critA, B: s.critB, C: s.critC, D: s.critD };
        ['critA', 'critB', 'critC', 'critD'].forEach((k) => delete s[k]);
        if (!D.sos[s.id]) D.sos[s.id] = { ideas: [], mistakes: [] };
      },
      validate: (v, old) => (v.id !== old.id && D.subjects.some((s) => s.id === v.id)) ? 'المعرّف مستخدم مسبقاً' : null,
      columns: [
        { label: '', render: (s) => `<span class="emoji-cell" style="background:${s.color}">${esc(s.icon)}</span>` },
        { label: 'المادة', render: (s) => `<b>${esc(s.name)}</b><div class="muted small en">${esc(s.en || '')}</div>` },
        { label: 'المعايير', render: (s) => `<div class="small">${IB.criteria.map((c) => `<span class="crit crit-${c}" style="width:18px;height:18px;font-size:.65rem">${c}</span> ${esc((s.criteria || {})[c] || '')}`).join('<br>')}</div>` },
        { label: 'المعلم', key: 'teacher' }
      ]
    });
  }

  /* ---------- الفعاليات ---------- */
  function pgEvents(host) {
    crud(host, {
      path: 'events', title: 'الفعاليات والأنشطة', single: 'فعالية', icon: '🎉', idPrefix: 'e',
      search: ['title', 'description', 'location'], sort: (a, b) => a.date.localeCompare(b.date),
      filters: [{ key: 'category', label: 'كل التصنيفات', options: () => [...new Set(['رحلة', 'مبادرة', 'مجلس الطلبة', 'مسابقة', 'احتفال', 'معرض', ...D.events.map((e) => e.category)])].map((x) => [x, x]) }],
      defaults: () => ({ category: 'مبادرة', status: 'auto', color: '#7c5cff', emoji: '🎉', date: toISODate(MYP.addDays(new Date(), 7)) }),
      schema: [
        { key: 'title', label: 'عنوان الفعالية', required: true, full: true },
        { key: 'category', label: 'التصنيف', type: 'select', options: () => [...new Set(['رحلة', 'مبادرة', 'مجلس الطلبة', 'مسابقة', 'احتفال', 'معرض', ...D.events.map((e) => e.category)])].map((x) => [x, x]) },
        { key: 'status', label: 'الحالة', type: 'select', options: [['auto', 'تلقائي حسب التاريخ'], ['registration', 'التسجيل مفتوح'], ['full', 'اكتمل العدد'], ['postponed', 'مؤجلة'], ['cancelled', 'ملغاة']] },
        { key: 'date', label: 'التاريخ', type: 'date', required: true },
        { key: 'endDate', label: 'تاريخ الانتهاء (اختياري)', type: 'date' },
        { key: 'time', label: 'الوقت', type: 'time' },
        { key: 'location', label: 'المكان' },
        { key: 'seats', label: 'عدد المقاعد', type: 'number', min: 0 },
        { key: 'emoji', label: 'الإيموجي', maxlength: 4 },
        { key: 'color', label: 'اللون', type: 'color' },
        { key: 'description', label: 'الوصف', type: 'textarea', full: true }
      ],
      columns: [
        { label: 'التاريخ', render: (e) => `<b class="en">${e.date}</b><div class="muted small">${relDay(e.date)}</div>` },
        { label: 'الفعالية', render: (e) => `${esc(e.emoji || '')} <b>${esc(e.title)}</b><div class="muted small">${esc(e.location || '')}</div>` },
        { label: 'التصنيف', render: (e) => `<span class="badge">${esc(e.category)}</span>` },
        { label: 'الحالة', render: (e) => `<span class="badge ${{ registration: 'ok', full: 'danger', postponed: 'warn', cancelled: 'danger' }[e.status] || ''}">${{ auto: 'تلقائي', registration: 'التسجيل مفتوح', full: 'اكتمل', postponed: 'مؤجلة', cancelled: 'ملغاة' }[e.status]}</span>` }
      ]
    });
  }

  /* ---------- الإنجازات ---------- */
  function pgAchievements(host) {
    crud(host, {
      path: 'achievements', title: 'جدار الإنجازات', single: 'إنجاز', icon: '🏆', idPrefix: 'ac', orderable: true,
      note: 'أضف رابط صورة (مثلاً من Google Drive العام أو أي استضافة صور) ليظهر بدلاً من الإيموجي.',
      search: ['title', 'students'], defaults: () => ({ emoji: '🏆', color: '#7c5cff', date: toISODate(new Date()) }),
      schema: [
        { key: 'title', label: 'عنوان الإنجاز', required: true, full: true },
        { key: 'students', label: 'الطلاب / الفريق', required: true, full: true },
        { key: 'category', label: 'التصنيف', placeholder: 'علوم، رياضة، فنون…' },
        { key: 'date', label: 'التاريخ', type: 'date' },
        { key: 'emoji', label: 'الإيموجي', maxlength: 4 },
        { key: 'color', label: 'اللون', type: 'color' },
        { key: 'image', label: 'رابط الصورة (اختياري)', type: 'url', full: true },
        { key: 'description', label: 'الوصف', type: 'textarea', full: true }
      ],
      columns: [
        { label: '', render: (a) => a.image ? `<img class="thumb" src="${esc(a.image)}" alt="">` : `<span class="emoji-cell" style="background:${a.color}">${esc(a.emoji)}</span>` },
        { label: 'الإنجاز', render: (a) => `<b>${esc(a.title)}</b><div class="muted small">${esc(a.students)}</div>` },
        { label: 'التصنيف', render: (a) => `<span class="badge">${esc(a.category || '')}</span>` }
      ]
    });
  }

  /* ---------- أخطاء الأبطال ---------- */
  function pgWisdom(host) {
    crud(host, {
      path: 'wisdom', title: 'بنك أخطاء الأبطال', single: 'بطاقة', icon: '🦉', idPrefix: 'w', size: 'md',
      search: ['mistake', 'fix'], filters: [{ key: 'subject', label: 'كل المواد', options: () => subjOpts() }],
      defaults: () => ({ subject: D.subjects[0].id, criterion: 'A', from: 4, to: 7 }),
      schema: [
        { key: 'subject', label: 'المادة', type: 'select', options: () => subjOpts(), required: true },
        { key: 'criterion', label: 'المعيار', type: 'select', options: IB.criteria.map((c) => [c, c]) },
        { key: 'from', label: 'المستوى قبل', type: 'number', min: 0, max: 8 },
        { key: 'to', label: 'المستوى بعد', type: 'number', min: 0, max: 8 },
        { key: 'mistake', label: 'الخطأ', type: 'textarea', full: true, required: true },
        { key: 'fix', label: 'كيف تم تصحيحه', type: 'textarea', full: true, required: true },
        { key: 'author', label: 'صاحب التجربة', full: true, placeholder: 'طالب MYP 3 — دفعة 2025' }
      ],
      columns: [
        { label: 'المادة', render: (w) => subjChip(w.subject) },
        { label: 'المعيار', render: (w) => critBadge(w.criterion) },
        { label: 'الخطأ ← التصحيح', render: (w) => `<div class="clamp">❌ ${esc(w.mistake)}</div><div class="clamp muted small">✅ ${esc(w.fix)}</div>` },
        { label: 'المستوى', render: (w) => `<span class="en">${w.from} → ${w.to}</span>` }
      ]
    });
  }

  /* ---------- SOS ---------- */
  let sosSubject = null;
  function pgSOS(host) {
    sosSubject = sosSubject || D.subjects[0].id;
    const box = document.createElement('section'); box.className = 'card'; host.appendChild(box);
    const draw = () => {
      const data = D.sos[sosSubject] || { ideas: [], mistakes: [] };
      box.innerHTML = `
        <div class="chips" style="margin-bottom:16px">${D.subjects.map((s) => `<button class="chip ${s.id === sosSubject ? 'active' : ''}" data-sos="${s.id}">${s.icon} ${esc(s.name)} <span class="muted">${((D.sos[s.id] || {}).ideas || []).length}</span></button>`).join('')}</div>
        <div class="form-grid">
          <div class="field"><label>💡 أهم القواعد والأفكار (سطر لكل فكرة)</label><textarea class="textarea" id="sosIdeas" rows="10">${esc(data.ideas.join('\n'))}</textarea></div>
          <div class="field"><label>⚠️ أخطاء يخصم عليها المعلمون (سطر لكل خطأ)</label><textarea class="textarea" id="sosMistakes" rows="10">${esc(data.mistakes.join('\n'))}</textarea></div>
        </div>
        <div class="row" style="margin-top:12px"><span class="muted small">تظهر هذه القوائم في وضع الإنقاذ مع مؤقت بومودورو والملفات الموسومة "مراجعة نهائية".</span><span class="spacer"></span><button class="btn btn-primary" id="sosSave">${icon('check')} حفظ</button></div>`;
    };
    draw();
    box.addEventListener('click', (e) => {
      const c = e.target.closest('[data-sos]'); if (c) { sosSubject = c.dataset.sos; return draw(); }
      if (e.target.closest('#sosSave')) {
        const lines = (id) => $(id).value.split('\n').map((s) => s.trim()).filter(Boolean);
        D.sos[sosSubject] = { ideas: lines('#sosIdeas'), mistakes: lines('#sosMistakes') };
        commit('تحديث وضع الإنقاذ: ' + subjName(sosSubject)); toast('تم الحفظ ✓'); draw();
      }
    });
  }

  /* ---------- الإعدادات والبيانات ---------- */
  function pgSettings(host) {
    const S = D.settings;
    host.innerHTML = `
      <div class="settings-grid">
        <section class="card">
          <div class="card-title" style="margin-bottom:14px">📣 شريط الإعلانات والإعدادات العامة</div>
          <form class="form-grid" id="genForm">
            ${fieldHTML({ key: 'show', label: 'شريط الإعلان', type: 'checkbox', checkLabel: 'إظهار الشريط أعلى المنصة' }, S.announcement.show)}
            ${fieldHTML({ key: 'defaultSection', label: 'الشعبة الافتراضية للزوار الجدد', type: 'select', options: () => D.sections.map((s) => [s.id, `${s.myp} — ${s.name}`]) }, S.defaultSection)}
            ${fieldHTML({ key: 'text', label: 'نص الإعلان', full: true }, S.announcement.text)}
            ${fieldHTML({ key: 'link', label: 'رابط الإعلان (اختياري)', full: true, placeholder: '#countdown أو https://…', hint: 'روابط داخلية: #countdown، #vault، #events، #tools/calc' }, S.announcement.link)}
          </form>
          <div class="row" style="margin-top:12px"><span class="spacer"></span><button class="btn btn-primary" id="genSave">${icon('check')} حفظ</button></div>
        </section>

        <section class="card">
          <div class="card-title" style="margin-bottom:14px">${icon('lock')} تغيير كلمة المرور</div>
          ${Store.needsCloudLogin() ? `<p class="muted small" style="margin-bottom:12px">أنت مسجّل بحساب Supabase: <b class="en">${esc(Store.authUser() || '')}</b>. تُدار كلمة مرور هذا الحساب من لوحة Supabase ← Authentication ← Users. النموذج أدناه يخص الوضع المحلي فقط.</p>` : ''}
          <form class="form-grid" id="pwForm" autocomplete="off">
            ${fieldHTML({ key: 'cur', label: 'كلمة المرور الحالية', type: 'password', full: true, required: true })}
            ${fieldHTML({ key: 'n1', label: 'كلمة المرور الجديدة', type: 'password', required: true, hint: '8 أحرف على الأقل' })}
            ${fieldHTML({ key: 'n2', label: 'تأكيد كلمة المرور', type: 'password', required: true })}
          </form>
          <div class="row wrap" style="margin-top:12px">
            <span class="muted small">${localStorage.getItem(K.pwHash) ? '🔸 تُستخدم كلمة مرور مخصصة (محفوظة في هذا المتصفح).' : '🔹 تُستخدم كلمة المرور من config.js'}</span>
            <span class="spacer"></span>
            ${localStorage.getItem(K.pwHash) ? `<button class="btn btn-ghost btn-sm" id="pwRevert">العودة لكلمة config.js</button>` : ''}
            <button class="btn btn-primary" id="pwSave">${icon('lock')} تحديث</button>
          </div>
        </section>

        <section class="card">
          <div class="card-title" style="margin-bottom:6px">💾 النسخ الاحتياطي (JSON)</div>
          <p class="muted small" style="margin-bottom:14px">صدّر كامل محتوى المنصة كملف JSON، أو استورد نسخة سابقة. مفيد للنقل بين الأجهزة أو قبل الربط بقاعدة بيانات.</p>
          <div class="row wrap">
            <button class="btn btn-primary" id="expBtn">${icon('download')} تصدير JSON</button>
            <label class="btn btn-ghost" for="impFile">${icon('upload')} استيراد JSON</label>
            <input type="file" id="impFile" accept=".json,application/json" hidden>
            <button class="btn btn-ghost" id="copyJson">${icon('copy')} نسخ JSON</button>
          </div>
          <hr class="divider">
          <div class="row wrap"><span class="muted small">حجم البيانات: <b class="en">${(Store.exportJSON().length / 1024).toFixed(1)} KB</b></span><span class="spacer"></span>
            <button class="btn btn-danger btn-sm" id="resetBtn">${icon('reset')} إعادة البيانات الأولية</button></div>
        </section>

        <section class="card">
          <div class="card-title" style="margin-bottom:6px">${icon('database')} الربط السحابي (Supabase)</div>
          <p class="muted small" style="margin-bottom:12px">المصدر الحالي: <b>${esc(Store.adapter().label)}</b>.
            ${Store.isCloud() ? 'كل حفظ في اللوحة يُنشر تلقائياً ويظهر لكل الزوار خلال ثوانٍ، ورفع الملفات مفعّل.' : 'التعديلات الآن محفوظة على هذا المتصفح فقط ولا تصل للطلاب. أضف <code class="en">SUPABASE_URL</code> و <code class="en">SUPABASE_ANON_KEY</code> في <code class="en">assets/js/config.js</code> ثم انشر الموقع (الخطوات في README).'}</p>
          <div class="row wrap">
            <button class="btn btn-ghost" id="pullBtn" ${!Store.isCloud() ? 'disabled' : ''}>${icon('download')} سحب من السحابة</button>
            <button class="btn btn-primary" id="pushBtn" ${!Store.isCloud() ? 'disabled' : ''}>${icon('upload')} نشر إلى السحابة</button>
            ${Store.isCloud() ? `<button class="btn btn-ghost" id="testCloud">${icon('activity')} اختبار الاتصال</button>` : ''}
          </div>
          <p class="muted small" id="cloudTestOut" style="margin-top:10px"></p>
        </section>
      </div>`;

    $('#genSave').onclick = () => {
      const f = $('#genForm').elements;
      S.announcement = { show: f.show.checked, text: f.text.value.trim(), link: f.link.value.trim() };
      S.defaultSection = f.defaultSection.value;
      commit('تحديث الإعدادات العامة'); toast('تم الحفظ ✓');
    };
    $('#pwSave').onclick = async () => {
      const f = $('#pwForm').elements;
      if (!(await checkPassword(f.cur.value))) return toast('كلمة المرور الحالية غير صحيحة', 'err');
      if (f.n1.value.length < 8) return toast('كلمة المرور الجديدة قصيرة (8 أحرف على الأقل)', 'err');
      if (f.n1.value !== f.n2.value) return toast('التأكيد غير مطابق', 'err');
      localStorage.setItem(K.pwHash, await sha256(f.n1.value));
      log('تغيير كلمة المرور'); toast('تم تحديث كلمة المرور ✓'); pgSettings(host);
    };
    const rv = $('#pwRevert');
    rv && (rv.onclick = async () => { if (await confirmDialog('حذف كلمة المرور المخصصة والعودة لكلمة config.js؟', { okText: 'تأكيد', danger: false })) { localStorage.removeItem(K.pwHash); toast('تمت العودة'); pgSettings(host); } });
    $('#expBtn').onclick = () => { download(`mithaq-myp-backup-${toISODate(new Date())}.json`, Store.exportJSON()); log('تصدير نسخة احتياطية'); toast('تم تنزيل النسخة الاحتياطية ✓'); };
    $('#copyJson').onclick = () => MYP.copyText(Store.exportJSON()).then(() => toast('تم النسخ ✓'));
    $('#impFile').onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const text = await file.text();
        if (!(await confirmDialog(`استيراد "${file.name}" سيستبدل كل المحتوى الحالي. متابعة؟`, { okText: 'استيراد' }))) return;
        Store.importJSON(text); D = Store.get(); log('استيراد نسخة: ' + file.name); pushRemote(); toast('تم الاستيراد بنجاح ✓'); go();
      } catch (err) { toast('فشل الاستيراد: ' + err.message, 'err', 4000); }
      e.target.value = '';
    };
    $('#resetBtn').onclick = async () => {
      if (await confirmDialog('سيتم حذف كل التعديلات واستعادة البيانات الأولية. صدّر نسخة احتياطية أولاً!', { okText: 'إعادة الضبط' })) { Store.reset(); D = Store.get(); log('إعادة البيانات الأولية'); pushRemote(); toast('تمت إعادة الضبط'); go(); }
    };
    $('#pullBtn').onclick = async () => { try { setSaveState('syncing'); const ok = await Store.syncFromRemote({ throwErrors: true }); conflictWarned = false; D = Store.get(); setSaveState('ok', ok ? 'تم السحب' : 'لا بيانات سحابية'); go(); } catch (e) { setSaveState('err'); toast(e.message, 'err'); } };
    const tc = $('#testCloud');
    if (tc) tc.onclick = async () => {
      const out = $('#cloudTestOut'); out.textContent = 'جارٍ الاختبار…';
      const lines = [];
      try { const t = await Store.adapter().stamp(); lines.push('✓ قاعدة البيانات: ' + (t ? 'آخر نشر ' + new Date(t).toLocaleString('ar-BH-u-nu-latn') : 'متصلة (لا توجد نسخة منشورة بعد)')); }
      catch (e) { lines.push('✗ قاعدة البيانات: ' + e.message); }
      if (Store.canUpload()) {
        try { await Store.uploadFile(new File(['ok'], 'test.txt', { type: 'text/plain' }), { folder: '_test' }); lines.push('✓ التخزين (Storage): الرفع يعمل'); }
        catch (e) { lines.push('✗ التخزين (Storage): ' + e.message); }
      }
      out.innerHTML = lines.map(esc).join('<br>');
    };
    $('#pushBtn').onclick = async () => { try { setSaveState('syncing'); await Store.pushToRemote(); setSaveState('ok', 'تم النشر'); toast('تم النشر إلى السحابة ✓'); } catch (e) { setSaveState('err'); toast(e.message, 'err'); } };
  }

  /* ======================================================================
     6) التشغيل
     ====================================================================== */
  function boot() {
    $('#login').hidden = true; $('#admin').hidden = false;
    $$('[data-ic]').forEach((el) => { el.outerHTML = icon(el.dataset.ic); });
    MYP.applyTheme(document.documentElement.dataset.theme);
    $('#themeToggle').onclick = MYP.toggleTheme;
    $('#menuBtn').onclick = () => $('#sidebar').classList.toggle('open');
    $('#logout').onclick = () => { sessionStorage.removeItem(K.session); Store.signOut(); location.reload(); };
    window.addEventListener('hashchange', go);
    // انتهاء الجلسة
    setInterval(() => { if (!isLoggedIn()) { toast('انتهت الجلسة، يرجى تسجيل الدخول مجدداً', 'info'); setTimeout(() => location.reload(), 1500); } }, 60000);
    // تزامن مع تبويبات أخرى
    Store.subscribe((d) => { D = d; });
    // في الوضع السحابي: نبدأ دائماً من أحدث نسخة منشورة حتى لا نكتب فوق تعديلات جهاز آخر
    if (Store.isCloud()) {
      setSaveState('syncing', 'جلب أحدث نسخة…');
      Store.syncFromRemote({ throwErrors: true })
        .then((ok) => { D = Store.get(); setSaveState(ok ? 'idle' : 'ok', ok ? '' : 'السحابة فارغة — انشر من الإعدادات'); go(); })
        .catch((e) => { setSaveState('err', 'تعذر الاتصال بالسحابة'); toast('تعذر الاتصال بالسحابة: ' + e.message, 'err', 6000); go(); });
    } else { setSaveState('idle'); go(); }
  }

  MYP.initTheme();
  if (isLoggedIn()) boot(); else showLogin();
})();
