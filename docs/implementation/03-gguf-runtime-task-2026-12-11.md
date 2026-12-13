

## تقرير متابعة TASK-03-20261214-0210-gguf-runtime-hardening

- **SHA البداية:** `86aef5fea2dd687cabe6cab8125aa0afce9bbca4` بعد سحب `github/main`.
- **المراجعة:** تمت مراجعة مدير النماذج، خادم inference، خطط runtime، wrappers الخاصة بـ llama.rn، model safety، وواجهات الخادم وإدارة النماذج. لا يوجد دليل Android native في البيئة الحالية؛ ONNX/Tensor ليسا بديلاً عن llama.rn.
- **التغييرات:** أصبح مسار استيراد GGUF ينظف النسخة المنسوخة وسجل النموذج إذا فشل التحقق النهائي أو حفظ AsyncStorage، بدلاً من ترك ملف دائم يتيم. كما أصبحت ميزانية التفعيل تحسب الذاكرة التي ستُسترد من النموذج السابق قبل رفض تبديل النموذج، مع بقاء تحرير السياق السابق قبل تهيئة السياق الجديد لمنع تحميل نموذجين معاً. أضيفت دالة headroom نقية تعالج telemetry ذات `usedBytes = 0` وتعيد حالة غير معروفة عند غياب القياس.
- **الاختبارات المستهدفة:** نجحت 49/49 في `local-model-manager`, `local-server-http`, `local-server-lifecycle`, `projector-import`, و`model-safety`.
- **TypeScript وverify:** `pnpm check` و`pnpm verify` متوقفان عند خطأ سابق خارج نطاق GGUF في `app/voice/index.tsx`: تعريف الحزمة المثبتة `gassar-device-telemetry` لا يصدّر `startVoiceService` و`stopVoiceService`. لم أعدّل ملف الصوت أو تعريف الحزمة لأنه خارج ملكية الوكيل 03. نجح `git diff --check`.
- **القبول Android:** لم يُنفذ Development Build أو APK أو جهاز Android فعلي؛ لذلك لا يُعلن نجاح تحميل/تهيئة/inference/فك نص/محادثة متعددة الأدوار أو اختبار OOM على Android.
- **المشاكل المتبقية:** يلزم إصلاح تعارض واجهة voice مع نسخة bridge من الوكيل المختص، ثم إعادة `pnpm verify`. كما تبقى اختبارات GGUF الحقيقية على جهاز ARM64 مع نماذج كبيرة وmmproj والصوت والصور مطلوبة.
- **SHA الالتزام والمزامنة:** `566528baa05b41b49a1e50094263a9a6dd4dae9b`، وتحقق `pnpm github:sync` و`git ls-remote github refs/heads/main` من تطابقه.
