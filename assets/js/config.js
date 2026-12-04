/* ==========================================================================
   ميثاق MYP — ملف الإعدادات العامة (Config)
   --------------------------------------------------------------------------
   كل ما تحتاج تغييره بسرعة موجود هنا:
   - كلمة مرور لوحة التحكم (ADMIN_PASSWORD)
   - اسم المدرسة/المنصة
   - مصدر البيانات: محلي (localStorage) أو Supabase أو Google Sheets
   ========================================================================== */
window.MYP_CONFIG = {
  SITE_NAME: 'ميثاق MYP',
  SCHOOL_NAME: 'مدرسة الميثاق الإعدادية — برنامج السنوات المتوسطة',
  ACADEMIC_YEAR: '2026 – 2027',

  /* 🔐 كلمة مرور لوحة التحكم (غيّرها هنا مباشرة).
     ملاحظة: يمكن أيضاً تغييرها من داخل لوحة التحكم ← الإعدادات،
     وعندها تُحفظ (مُشفّرة SHA-256) في المتصفح وتتقدّم على هذه القيمة. */
  ADMIN_PASSWORD: 'mithaq@2026',

  /* مدة جلسة الأدمن بالدقائق قبل طلب تسجيل الدخول مجدداً */
  ADMIN_SESSION_MINUTES: 240,

  /* مصدر البيانات:
     'auto'     → (افتراضي) يستخدم Supabase تلقائياً متى أُضيف SUPABASE_URL و SUPABASE_ANON_KEY،
                  وإلا يعمل بالبيانات الأولية + localStorage فوراً دون أي إعداد.
     'local'    → localStorage فقط (لجهاز واحد — للتجربة)
     'supabase' → قاعدة بيانات سحابية: تعديلات الأدمن تظهر لكل الزوار من أي جهاز
     'sheets'   → Google Apps Script Web App مربوط بـ Google Sheet
     انظر README.md لخطوات الربط الكاملة. */
  DATA_SOURCE: 'auto',

  /* 🔑 مفاتيح مشروع Supabase (Project Settings ← API).
     المفتاح anon عام بطبيعته ومصمم ليكون في المتصفح؛ الحماية الفعلية عبر سياسات RLS. */
  SUPABASE_URL: '',       // مثال: https://xyzcompany.supabase.co
  SUPABASE_ANON_KEY: '',  // المفتاح العام anon public

  SUPABASE: {
    table: 'site_content',  // جدول المحتوى (صف واحد JSON)
    rowId: 'main',
    bucket: 'myp-files',    // حاوية Storage العامة لرفع الملفات والملخصات
    maxUploadMB: 25
  },

  /* كل كم ثانية تتحقق الواجهة الطلابية من وجود تحديث سحابي جديد (0 = إيقاف) */
  LIVE_REFRESH_SECONDS: 20,

  SHEETS: {
    webAppUrl: ''       // رابط نشر Apps Script (ينتهي بـ /exec)
  }
};
