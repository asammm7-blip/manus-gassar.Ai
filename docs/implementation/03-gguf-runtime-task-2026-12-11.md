# تقرير مهمة مسؤول GGUF/llama.rn

- **رقم الوكيل:** غير محدد من المنسق.
- **اسم المهمة:** تحسين تشغيل نماذج GGUF المحلية على Android عبر `llama.rn`، دورة الاستيراد، الذاكرة، جلسات inference، وواجهات التفعيل.
- **SHA البداية:** `d96e29d88a50a6e7d60ba9cf4091faaccbac5ea3`.
- **المستودع/الفرع:** `asammm7-blip/manus-gassar.Ai` / `main`.

## الملفات التي تمت مراجعتها

`AGENTS.md`، `docs/GITHUB_SYNC.md`، تقارير التدقيق والحالة، وملفات:

- `lib/local-model-manager.ts`
- `lib/local-model-server.ts`
- `lib/local-runtime-config.ts`
- `src/ml/gguf-runtime.native.ts`
- `src/ml/gguf-runtime.ts`
- `src/ml/model-safety.ts`
- `app/local-server.tsx`
- `app/models/index.tsx`
- `components/model-selector-modal.tsx`
- `lib/chat-context.tsx`
- اختبارات GGUF والخادم وProjector.

## الملفات المعدلة

- `lib/local-model-manager.ts`
- `lib/local-model-server.ts`
- `lib/chat-context.tsx`
- `src/ml/gguf-runtime.ts`
- `src/ml/model-safety.ts`
- `app/local-server.tsx`
- `app/models/index.tsx`
- `components/model-selector-modal.tsx`
- `tests/model-safety.test.ts`

## الوظائف المنفذة

1. إضافة تحقق runtime لنتيجة `loadLlamaModelInfo` قبل تهيئة السياق؛ رفض النموذج المحادثي عندما يعلن `isChatTemplateSupported=false`. هذا يميز قراءة metadata عن نجاح تهيئة المحرك ونجاح inference.
2. جمع حجم النموذج وملف `mmproj` في ميزانية الذاكرة عند التفعيل أو ربط Projector، مع إبقاء فحص مساحة التخزين قبل النسخ.
3. تحرير `releaseMultimodal` قبل `release` عند التبديل والتعطيل والحذف وفشل التهيئة.
4. الحفاظ على اسم الملف الأصلي عند تثبيت نموذج مختار من URI خارجي بدلاً من الاعتماد على اسم العرض المختصر.
5. إضافة ملكية generation بمعرف monotonically increasing في مدير النموذج حتى لا يحرر طلب قديم حالة طلب أحدث.
6. استبدال أعلام الخادم غير الذرية بـgeneration lease محجوز قبل أول `await`، مرتبط بالـsocket ومعرف الطلب؛ الإيقاف والتوقف المؤقت يطلبان الإيقاف من المالك الحالي، و`finally` لا يمحو حالة طلب آخر.
7. تمرير معاملات llama.rn المدعومة فعلياً: `min_p`، `typical_p`، `xtc_threshold`، `xtc_probability` المعطلة افتراضياً، `penalty_repeat`، و`penalty_last_n`، إضافة إلى temperature/top-k/top-p الموجودة.
8. تمرير إعدادات النموذج المتقدمة من `ChatContext` إلى المسار المحلي.
9. إضافة زر تعطيل فعلي للنموذج النشط في نافذة اختيار النماذج.
10. إزالة النموذج الوهمي من شاشتي النماذج والاختيار حتى لا يظهر كتشغيل محلي مكتمل.
11. تحديث وصف الخادم ليبين أن الصور/الصوت يتطلبان Vision/Projector وقدرات معلنة، وأن الأدوات تتطلب Chat Template مناسباً.

## المشاكل التي تم إصلاحها

- سباق طلبات inference قبل materialization، ومسح ملكية التوليد عند إنهاء طلب غير مالك.
- عدم احتساب `mmproj` في ميزانية موارد التفعيل.
- تسرب multimodal context عند إغلاق النموذج أو فشل تهيئته.
- احتمال استخدام اسم عرض مبتور عند نسخ النموذج إلى التخزين الدائم.
- حفظ إعدادات sampler المتقدمة دون وصولها إلى محرك llama.rn.
- وجود عناصر UI توحي بتشغيل محلي وهمي أو زر «مفعل» غير قابل للتعطيل.

## الاختبارات والفحوص

نجحت جميعها على نسخة المصدر الحالية:

- `pnpm check` — ناجح.
- الاختبارات المستهدفة: **44 اختباراً ناجحاً في 6 ملفات**، تشمل `model-safety` و`local-model-manager` و`local-model-server` وHTTP/lifecycle و`projector-import`.
- `pnpm verify` — ناجح:
  - Vitest: **262 اختباراً ناجحاً في 36 ملفاً**.
  - `test:sync`: **40 اختباراً ناجحاً**.
  - `lint`: ناجح.
  - `build:server`: ناجح.
  - `git diff --check`: ناجح.
- تم تثبيت الاعتماديات عبر `pnpm install --frozen-lockfile --ignore-scripts`؛ لم يتغير lockfile.
- تمت مراجعة عقد `llama.rn@0.13.0-rc.6` المثبتة، وتأكد دعم معاملات sampler المذكورة و`isChatTemplateSupported` في `loadLlamaModelInfo`.

## ما لم يُثبت بعد

- لم يُنتج APK/AAB ولم يُشغل Gradle أو Development Build Android.
- لم تُجرَ محادثة GGUF فعلية متعددة الأدوار على هاتف Android حقيقي.
- لم يُثبت سلوك OOM أو GPU/CPU أو Projector على أجهزة Android فعلية بموديلات GGUF حقيقية.
- لم يُثبت tokenizer/Chat Template لكل عائلة نموذج بمصفوفة ملفات فعلية؛ الموجود حالياً رفض صريح عند إعلان llama.rn عدم دعم قالب المحادثة، وليس شهادة توافق عامة لكل العائلات.
- لم يُثبت الإيقاف والتبديل ونقص الذاكرة على جهاز فعلي؛ اختبارات المصدر تغطي lease والتسلسل والتنظيف فقط.

## تعليمات للوكيل التالي

1. نفّذ Development Build أصلياً على Android 10+ مع نموذج GGUF صغير ثم نموذج Vision و`mmproj` مطابق.
2. سجّل أدلة منفصلة لتحميل الملف، قراءة metadata، تهيئة llama.rn، أول inference، فك النص، محادثة متعددة الأدوار، الإيقاف، التبديل، الحذف، وفشل الذاكرة.
3. تحقق أن `loadLlamaModelInfo` يعطي metadata وقالباً صحيحين لكل عائلة مستهدفة قبل توسيع capability detection.
4. لا تعتبر نجاح ONNX أو قراءة Tensor أو نجاح TypeScript دليلاً على نجاح LLM المحلي.
5. اقرأ `docs/GITHUB_SYNC.md` قبل المزامنة، ولا ترفع ملفات GGUF أو APK أو الأسرار.

## نتيجة الالتزام والمزامنة

- **SHA الالتزام الناتج عن دفعة التنفيذ:** `d0cc83a4bd7d02d1d8ce72ded41cdfd8eb92658d`.
- **حالة GitHub:** نجحت `pnpm github:sync` بعد إضافة remote `github` المطلوب بالعنوان المعتمد، مع إبقاء `origin` كما كان. اجتازت النسخة immutable أوامر `check` و`test` و`test:sync` و`lint`، وتم التحقق من دفع SHA إلى الفرع `main`.
- **حدود النتيجة:** هذه مزامنة مصدر JavaScript/TypeScript؛ لا تعني إصدار APK/AAB أو تحقق Android native على جهاز.
