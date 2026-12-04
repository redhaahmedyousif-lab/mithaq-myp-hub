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
    save(data, { silent = false } = {}) {
      data.meta = Object.assign({}, data.meta, { updatedAt: new Date().toISOString() });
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
     كل محول يوفّر: pull() → data | null ، push(data) → void
     ========================================================================== */
  const Adapters = {
    local: {
      label: 'التخزين المحلي (localStorage)',
      async pull() { return null; },
      async push() { /* لا شيء: الحفظ محلي أصلاً */ }
    },

    /* Supabase: جدول بعمودين (id text primary key, data jsonb, updated_at timestamptz) */
    supabase: {
      label: 'Supabase',
      headers() {
        const c = CFG.SUPABASE || {};
        return { apikey: c.anonKey, Authorization: 'Bearer ' + c.anonKey, 'Content-Type': 'application/json' };
      },
      async pull() {
        const c = CFG.SUPABASE || {};
        if (!c.url || !c.anonKey) throw new Error('إعدادات Supabase غير مكتملة في config.js');
        const res = await fetch(`${c.url}/rest/v1/${c.table}?id=eq.${encodeURIComponent(c.rowId)}&select=data`, { headers: this.headers() });
        if (!res.ok) throw new Error('Supabase: ' + res.status);
        const rows = await res.json();
        return rows[0] ? rows[0].data : null;
      },
      async push(data) {
        const c = CFG.SUPABASE || {};
        const res = await fetch(`${c.url}/rest/v1/${c.table}`, {
          method: 'POST',
          headers: Object.assign(this.headers(), { Prefer: 'resolution=merge-duplicates' }),
          body: JSON.stringify({ id: c.rowId, data, updated_at: new Date().toISOString() })
        });
        if (!res.ok) throw new Error('Supabase: ' + res.status + ' ' + (await res.text()));
      }
    },

    /* Google Sheets عبر Apps Script Web App (الكود في README) */
    sheets: {
      label: 'Google Sheets (Apps Script)',
      async pull() {
        const url = (CFG.SHEETS || {}).webAppUrl;
        if (!url) throw new Error('أضف رابط Apps Script في config.js');
        const res = await fetch(url + '?action=get');
        if (!res.ok) throw new Error('Sheets: ' + res.status);
        const json = await res.json();
        return json && json.data ? json.data : null;
      },
      async push(data) {
        const url = (CFG.SHEETS || {}).webAppUrl;
        // text/plain لتجنّب طلب CORS preflight مع Apps Script
        const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: 'save', data }) });
        if (!res.ok) throw new Error('Sheets: ' + res.status);
      }
    }
  };

  Store.adapter = () => Adapters[CFG.DATA_SOURCE] || Adapters.local;

  /** عند بدء التشغيل: إن كان المصدر سحابياً نجلب أحدث نسخة ونخزنها محلياً */
  Store.syncFromRemote = async function () {
    const ad = this.adapter();
    if (ad === Adapters.local) return false;
    try {
      const remote = await ad.pull();
      if (remote) { cache = withDefaults(remote); this.save(cache); return true; }
    } catch (e) { console.warn('[Store] تعذر الجلب من المصدر السحابي:', e.message); }
    return false;
  };
  Store.pushToRemote = async function () { await this.adapter().push(this.get()); };

  window.Store = Store;
})();
