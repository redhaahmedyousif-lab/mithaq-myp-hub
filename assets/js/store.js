/* ==========================================================================
   ميثاق MYP — طبقة البيانات (Store + Adapters)
   --------------------------------------------------------------------------
   - المصدر الأساسي: localStorage (يعمل فوراً).
   - محولات اختيارية: Supabase / Google Sheets (Apps Script) — انظر README.
   - تزامن فوري بين التبويبات: أي تعديل في لوحة التحكم يظهر في الواجهة الطلابية
     المفتوحة في تبويب آخر دون إعادة تحميل.
   ========================================================================== */
(function () {
  'use strict';
  const CFG = window.MYP_CONFIG || {};
  const DATA_KEY = 'mithaq-myp:data:v1';
  const listeners = new Set();
  let cache = null;

  /* ---------- دمج آمن: يضمن وجود أي مفتاح جديد أُضيف للبيانات الأولية ---------- */
  function withDefaults(data) {
    const seed = window.MYP_SEED();
    if (!data || typeof data !== 'object') return seed;
    Object.keys(seed).forEach((k) => { if (data[k] === undefined) data[k] = seed[k]; });
    if (!data.settings.announcement) data.settings.announcement = seed.settings.announcement;
    return data;
  }

  function readLocal() {
    try { const raw = localStorage.getItem(DATA_KEY); return raw ? JSON.parse(raw) : null; }
    catch (e) { console.warn('[Store] بيانات تالفة، سيتم استخدام البيانات الأولية', e); return null; }
  }

  const Store = {
    KEY: DATA_KEY,

    /** قراءة كل البيانات (من الذاكرة المؤقتة أو localStorage أو البيانات الأولية) */
    get() {
      if (!cache) {
        cache = withDefaults(readLocal());
        if (!readLocal()) this.save(cache, { silent: true });
      }
      return cache;
    },

    /** حفظ كامل البيانات */
    save(data, { silent = false, keepMeta = false } = {}) {
      if (!keepMeta) data.meta = Object.assign({}, data.meta, { updatedAt: new Date().toISOString() });
      cache = data;
      try { localStorage.setItem(DATA_KEY, JSON.stringify(data)); }
      catch (e) { window.MYP && MYP.toast('تعذر الحفظ: مساحة التخزين ممتلئة', 'err'); throw e; }
      if (!silent) listeners.forEach((fn) => fn(data));
      return data;
    },

    /** تعديل جزئي عبر دالة: Store.update(d => { d.files.push(...) }) */
    update(mutator) { const d = this.get(); mutator(d); return this.save(d); },

    reset() { cache = window.MYP_SEED(); return this.save(cache); },

    exportJSON() { return JSON.stringify(this.get(), null, 2); },

    importJSON(text) {
      const parsed = JSON.parse(text);
      const required = ['subjects', 'files', 'countdown', 'timetable'];
      const missing = required.filter((k) => !(k in parsed));
      if (missing.length) throw new Error('ملف غير صالح — مفاتيح مفقودة: ' + missing.join('، '));
      return this.save(withDefaults(parsed));
    },

    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    /* ---------- مساعدات قراءة شائعة ---------- */
    subject(id) { return this.get().subjects.find((s) => s.id === id) || { id, name: id || '—', color: '#64748b', icon: '📘', criteria: { A: 'A', B: 'B', C: 'C', D: 'D' } }; },
    file(id) { return this.get().files.find((f) => f.id === id); },
    section(id) { return this.get().sections.find((s) => s.id === id); }
  };

  // تزامن بين التبويبات
  window.addEventListener('storage', (e) => {
    if (e.key !== DATA_KEY) return;
    cache = null;
    const d = Store.get();
    listeners.forEach((fn) => fn(d));
  });

  /* ==========================================================================
     المحولات السحابية (Remote Adapters)
     كل محول يوفّر: pull() → {data, updatedAt} | null ، push(data) ، stamp() → updatedAt | null
     ========================================================================== */
  /** إعدادات Supabase الموحّدة (تدعم الأسماء الجديدة والقديمة في config.js) */
  function sb() {
    const c = CFG.SUPABASE || {};
    return {
      url: String(CFG.SUPABASE_URL || c.url || '').replace(/\/+$/, ''),
      key: CFG.SUPABASE_ANON_KEY || c.anonKey || '',
      table: c.table || 'site_content',
      rowId: c.rowId || 'main',
      bucket: c.bucket || 'myp-files',
      maxMB: c.maxUploadMB || 25
    };
  }
  const sbReady = () => { const c = sb(); return !!(c.url && c.key); };

  /* ---------- جلسة الأدمن في Supabase Auth ----------
     القراءة متاحة للجميع بالمفتاح العام، أما الكتابة (حفظ المحتوى ورفع الملفات)
     فتتطلب حساب أدمن مسجّلاً في Supabase Auth — تفرضها سياسات RLS في قاعدة البيانات. */
  const AUTH_KEY = 'mithaq-myp:sb-auth';
  const readAuth = () => { try { return JSON.parse(sessionStorage.getItem(AUTH_KEY)) || null; } catch (e) { return null; } };
  const writeAuth = (a) => (a ? sessionStorage.setItem(AUTH_KEY, JSON.stringify(a)) : sessionStorage.removeItem(AUTH_KEY));
  async function authRequest(grant, body) {
    const c = sb();
    const res = await fetch(`${c.url}/auth/v1/token?grant_type=${grant}`, { method: 'POST', headers: { apikey: c.key, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error_description || json.msg || json.message || ('Auth ' + res.status));
    const a = { token: json.access_token, refresh: json.refresh_token, exp: Date.now() + (json.expires_in || 3600) * 1000, email: (json.user || {}).email };
    writeAuth(a); return a;
  }
  /** رمز الوصول الحالي (يُجدَّد تلقائياً قبل انتهائه) — أو المفتاح العام للزوار */
  async function bearer() {
    let a = readAuth();
    if (a && a.exp - 60000 < Date.now()) {
      try { a = await authRequest('refresh_token', { refresh_token: a.refresh }); } catch (e) { writeAuth(null); a = null; }
    }
    return a ? a.token : sb().key;
  }

  const Adapters = {
    local: {
      id: 'local', cloud: false,
      label: 'التخزين المحلي (هذا المتصفح فقط)',
      async pull() { return null; },
      async push() { /* لا شيء: الحفظ محلي أصلاً */ },
      async stamp() { return null; }
    },

    /* Supabase: جدول بثلاثة أعمدة (id text primary key, data jsonb, updated_at timestamptz) */
    supabase: {
      id: 'supabase', cloud: true,
      label: 'Supabase (سحابي — لكل الأجهزة)',
      async headers() { const c = sb(); return { apikey: c.key, Authorization: 'Bearer ' + (await bearer()), 'Content-Type': 'application/json' }; },
      check() { if (!sbReady()) throw new Error('أضف SUPABASE_URL و SUPABASE_ANON_KEY في config.js'); return sb(); },
      async pull() {
        const c = this.check();
        const res = await fetch(`${c.url}/rest/v1/${c.table}?id=eq.${encodeURIComponent(c.rowId)}&select=data,updated_at`, { headers: await this.headers(), cache: 'no-store' });
        if (!res.ok) throw new Error('Supabase ' + res.status + ': ' + (await res.text()).slice(0, 160));
        const rows = await res.json();
        return rows[0] ? { data: rows[0].data, updatedAt: rows[0].updated_at } : null;
      },
      /** طلب خفيف: آخر وقت تحديث فقط (للتحديث الحي دون تنزيل كل البيانات) */
      async stamp() {
        const c = this.check();
        const res = await fetch(`${c.url}/rest/v1/${c.table}?id=eq.${encodeURIComponent(c.rowId)}&select=updated_at`, { headers: await this.headers(), cache: 'no-store' });
        if (!res.ok) throw new Error('Supabase ' + res.status);
        const rows = await res.json();
        return rows[0] ? rows[0].updated_at : null;
      },
      async push(data) {
        const c = this.check();
        const updatedAt = new Date().toISOString();
        const res = await fetch(`${c.url}/rest/v1/${c.table}?on_conflict=id`, {
          method: 'POST',
          headers: Object.assign(await this.headers(), { Prefer: 'resolution=merge-duplicates,return=minimal' }),
          body: JSON.stringify({ id: c.rowId, data, updated_at: updatedAt })
        });
        if (res.status === 401 || res.status === 403) throw new Error('لا صلاحية للكتابة — سجّل الدخول بحساب الأدمن في Supabase (أو انتهت الجلسة)');
        if (!res.ok) throw new Error('Supabase ' + res.status + ': ' + (await res.text()).slice(0, 160));
        return updatedAt;
      }
    },

    /* Google Sheets عبر Apps Script Web App (الكود في README) */
    sheets: {
      id: 'sheets', cloud: true,
      label: 'Google Sheets (Apps Script)',
      async pull() {
        const url = (CFG.SHEETS || {}).webAppUrl;
        if (!url) throw new Error('أضف رابط Apps Script في config.js');
        const res = await fetch(url + '?action=get', { cache: 'no-store' });
        if (!res.ok) throw new Error('Sheets: ' + res.status);
        const json = await res.json();
        return json && json.data ? { data: json.data, updatedAt: (json.data.meta || {}).updatedAt || null } : null;
      },
      async stamp() { const r = await this.pull(); return r ? r.updatedAt : null; },
      async push(data) {
        const url = (CFG.SHEETS || {}).webAppUrl;
        // text/plain لتجنّب طلب CORS preflight مع Apps Script
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'save', data }) });
        if (!res.ok) throw new Error('Sheets: ' + res.status);
        return (data.meta || {}).updatedAt || new Date().toISOString();
      }
    }
  };

  /** المحول الفعّال: 'auto' يختار Supabase تلقائياً عند توفر المفاتيح */
  Store.adapter = () => {
    const src = CFG.DATA_SOURCE || 'auto';
    if (src === 'auto') return sbReady() ? Adapters.supabase : Adapters.local;
    return Adapters[src] || Adapters.local;
  };
  Store.isCloud = () => Store.adapter().cloud;

  /* آخر نسخة سحابية رأيناها (لمقارنة التحديثات) */
  const REMOTE_AT = 'mithaq-myp:remote-at';
  const getSeen = () => localStorage.getItem(REMOTE_AT) || '';
  const setSeen = (t) => { if (t) localStorage.setItem(REMOTE_AT, t); };

  /** جلب أحدث نسخة سحابية وتخزينها محلياً. يُرجع true إن تغيّرت البيانات */
  Store.syncFromRemote = async function ({ throwErrors = false } = {}) {
    const ad = this.adapter();
    if (!ad.cloud) return false;
    try {
      const remote = await ad.pull();
      if (!remote || !remote.data) return false;
      setSeen(remote.updatedAt);
      cache = withDefaults(remote.data);
      this.save(cache, { silent: true, keepMeta: true });
      return true;
    } catch (e) {
      console.warn('[Store] تعذر الجلب من المصدر السحابي:', e.message);
      if (throwErrors) throw e;
    }
    return false;
  };

  /** نشر البيانات الحالية إلى السحابة */
  Store.pushToRemote = async function () {
    const t = await this.adapter().push(this.get());
    setSeen(t);
    return t;
  };

  /** هل توجد نسخة سحابية أحدث من آخر ما رأيناه؟ */
  Store.hasRemoteUpdate = async function () {
    const ad = this.adapter(); if (!ad.cloud) return false;
    const t = await ad.stamp();
    return !!t && t !== getSeen();
  };

  /**
   * التحديث الحي للزوار: يفحص السحابة دورياً (وعند العودة للتبويب)،
   * وإن وُجدت نسخة أحدث يجلبها ويُبلغ المستمعين ليُعاد الرسم دون إعادة تحميل.
   */
  Store.startLive = function (seconds = CFG.LIVE_REFRESH_SECONDS || 20) {
    if (!this.isCloud() || !seconds) return () => {};
    let busy = false;
    const tick = async () => {
      if (busy || document.hidden) return;
      busy = true;
      try {
        if (await this.hasRemoteUpdate() && await this.syncFromRemote()) listeners.forEach((fn) => fn(cache, { remote: true }));
      } catch (e) { console.warn('[Store] فحص التحديث:', e.message); }
      busy = false;
    };
    const timer = setInterval(tick, seconds * 1000);
    const onVis = () => { if (!document.hidden) tick(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVis); };
  };

  /* ==========================================================================
     رفع الملفات إلى Supabase Storage (حاوية عامة)
     يُرجع رابطاً عاماً دائماً يمكن لأي طالب فتحه أو تحميله من أي جهاز.
     ========================================================================== */
  Store.canUpload = () => Store.adapter().id === 'supabase';
  Store.uploadFile = async function (file, { folder = 'files', onProgress } = {}) {
    if (!this.canUpload()) throw new Error('رفع الملفات يتطلب ربط Supabase (أضف المفاتيح في config.js)');
    const c = sb();
    if (file.size > c.maxMB * 1024 * 1024) throw new Error(`حجم الملف أكبر من ${c.maxMB}MB`);
    // اسم آمن: تاريخ + معرف عشوائي + امتداد الملف الأصلي (أسماء عربية تُحفظ في سجل الملف لا في المسار)
    const ext = (file.name.match(/\.[a-z0-9]{1,8}$/i) || [''])[0].toLowerCase();
    const path = `${folder}/${new Date().toISOString().slice(0, 10)}-${Math.random().toString(36).slice(2, 10)}${ext}`;
    const url = `${c.url}/storage/v1/object/${c.bucket}/${path}`;
    const token = await bearer();
    // XMLHttpRequest لدعم شريط التقدم
    await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url);
      xhr.setRequestHeader('apikey', c.key);
      xhr.setRequestHeader('Authorization', 'Bearer ' + token);
      xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
      xhr.setRequestHeader('x-upsert', 'false');
      xhr.setRequestHeader('cache-control', '3600');
      xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
      xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error('Storage ' + xhr.status + ': ' + (xhr.responseText || '').slice(0, 160))));
      xhr.onerror = () => reject(new Error('تعذر الاتصال بـ Supabase Storage'));
      xhr.send(file);
    });
    return { url: `${c.url}/storage/v1/object/public/${c.bucket}/${path}`, path, name: file.name, size: file.size, type: file.type };
  };

  /* ---------- واجهة المصادقة للوحة التحكم ---------- */
  Store.needsCloudLogin = () => Store.adapter().id === 'supabase';
  Store.signIn = (email, password) => authRequest('password', { email, password });
  Store.signOut = () => writeAuth(null);
  Store.authUser = () => { const a = readAuth(); return a ? a.email : null; };

  /** رابط تحميل مباشر لملفات Storage العامة */
  Store.downloadUrl = (u) => (u && u.includes('/storage/v1/object/public/') ? u + (u.includes('?') ? '&' : '?') + 'download=' : '');

  window.Store = Store;
})();
