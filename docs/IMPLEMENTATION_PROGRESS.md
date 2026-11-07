# سجل تقدم التنفيذ — Gassar.AI

خط الأساس `c21b19d39881395209af12ef526a825cf4ef800c`؛ تقارير تدقيق 2026-11-07 أدلة غير قابلة للتعديل. الحالة التفصيلية في `IMPLEMENTATION_STATUS.json`، وليست قائمة مهام مقدمة على أنها ميزات منفذة. `containing-commit` يعني التزام Git الحامل؛ يثبت المنسق SHA البعيد في نتيجة المرحلة بدل SHA ذاتي داخل ملف الالتزام نفسه.

## 2026-11-07 — 01-release-safety: خطوة مصدر متماسكة قبل الحفظ

نُفذ تأمين المزامنة أولًا: جميع URLs الموسعة والوجهة الصريحة، snapshot SHA مع blobs وبصمات ومصدر للقراءة فقط، اعتماد offline/frozen معزول، إزالة skip، فحص تاريخ/رسائل، حالة محررة وفشل لا يحتفظ بنجاح قديم، hooks محفوظة، وCI للـcheck/test/test:sync/lint بصلاحية قراءة بلا نشر.

BE-09 وBE-10 مغلقان على مستوى المصدر المختبر؛ BE-11 جزئي فقط في نطاق المزامنة. أُنشئ السجل لجميع79 نتيجة وعشر إضافات؛ جميع الإضافات pending. أساس ADD-10 المحلي ليس لوحة تجربة مستخدم ولا طاقة أصلية. فحوص العمل: TypeScript ناجح؛ Vitest 96 ناجحة وauth واحد متخطى؛ Python40؛ lint صفر أخطاء و33 تحذيرًا قديمًا. تقرير `docs/implementation/01-release-safety.md` مكتوب قبل الالتزام.

أداة `manus-tools.webdev_save_checkpoint` غير مكشوفة لهذا العامل وفق طلب تعريفها؛ Git checkpoint المصرح بديل لحفظ المصدر مع hook وفحص snapshot. يجب على المنسق استدعاء checkpoint المنتج إذا توافرت أداته. لا ادعاء رقم Manus checkpoint أو إثبات جهاز/APK أو تشغيل CI بعيد. نتيجة المرحلة المنظمة تسجل SHA Git والـmain المتحقق بعد الحفظ؛ لا يحوّل هذا السجل فحص المصدر إلى native proof.

## 2026-11-07 — 02-chat-data: مصدر مختبر وجاهز لحفظ المنسق

أُكملت تغييرات العامل السابق دون استبدالها عشوائياً، ثم أُغلقت فجوات واجهة الإعدادات والتوليد وأخطاء async. مصدر المحادثة normalized واحد، hydration إصدارية وحفظ متسلسل، سياسة no-save متزامنة لا تحفظ فترة خاصة بأثر رجعي، نطاق guest/local/verified مع ترحيل إضافي يحفظ الأصل، requestId/conversationId/epoch يملك النتيجة، retry للسؤال نفسه، تحرير/تجديد/نسخ مع فروع قابلة للاستعادة، إعدادات per-model مركزية، draft IDs في الذاكرة بدلاً من محتوى URL، وbackup primitives بمخطط allowlist/64MiB وmerge/replace. اختبارات إضافية أثبتت عدم نقل أخطاء/رد A إلى B، namespace capture قبل التفعيل، وحذف الحساب A مع كتابات مؤجلة دون إعادة بياناته أو حذف/خروج B.

فحوص المرحلة: TypeScript ناجح؛ الاختبارات المركزة59 في4 ملفات (27 chat-data +19 storage/auth/drafts/backup +6 actual screen callbacks +7 cloud adapter)؛ suite كاملة152 ناجحة وauth خلفي قديم واحد متخطى؛ Python40؛ lint0 أخطاء و27 تحذيراً؛ diff check ناجح؛ التدقيق الأصلي غير معدل. اختبارات callbacks تستورد الشاشات الحقيقية مع React/native mocks ولا تُعد native rendering/جهازاً. لا طلب حي/مدفوع أو API account أو تعديل DB أو قراءة أسرار.

السجل المعاد حسابه يحوي79 بنداً:2 مصدر مختبر من المرحلة01،8 مصدر مختبر والتحقق الأصلي pending،7 جزئية،62 pending،0 blocked؛10 إضافات:2 جزئية و8 pending. UI-02/03/04/05/07 وBE-02 وCLD-06 وATT-06 مغلقة على مستوى source-tested مع native validation pending. UI-01/06/12 وATT-05 وCLD-07 وML-04 جزئية؛ BE-11 يبقى جزئياً من المرحلة01. ADD-02 وADD-09 أساس فعلي جزئي وليس مركز بيانات أو تجربة عربية كاملة.

التقرير `docs/implementation/02-chat-data.md` كتب قبل التسليم. SHA السابق المثبت للبنود القديمة استبدل بـ`f800747990d0263be55a484177a93d391ad03ff1`؛ البنود الجديدة تستخدم `containing-commit` فقط. `releaseEvidence.checkpointTool=parent-handled`؛ لم ينفذ العامل add/commit/push أو يستكشف checkpoint MCP. الشجرة غير الملتزمة متوقعة وجاهزة لحفظ الأب ومزامنته فوراً. لا يُعد غياب أداة العامل مانع هذه المرحلة.

باقي العقود: sampler المتقدم معطل حتى mapping backend03؛ قفل lifecycle لجميع GGUF/server وتوقف native وstream/result/tokenize للمرحلة03؛ history12 ليس token budget؛ مرفقات app-owned bytes/IDs/hash/real size/aggregate/platform readers/OCR/RAG للمرحلة04 دون حذف originals؛ سجل Gemini القديم غير المنسوب محفوظ إلى قرار Data Center صريح؛ secure keys/deadlines/SSE/usage للمرحلة05؛ STT/TTS نصف مزدوجة للمرحلة06؛ OAuth/session الحقيقي للمرحلة08؛ مركز البيانات/تشفير/RTL/Markdown والوصول للمرحلة09؛ APK/JSI/ABI/16KB/جهاز وCI/checkpoint SHA للمرحلة10. Android SDK57 native مطلوب، وليس Expo Go. لا فشل حاجب للمصدر؛ status=completed-with-validation-gaps.

## 2026-11-07 — 03-release-prep: فتح المرفقات من المحادثة

أضيف فتح الصور والملفات المحلية من معاينة المرفق داخل المحادثة، مع فحص `Linking.canOpenURL` قبل فتح الروابط أو URI الملف، مع إبقاء زر إزالة المرفق ومسار المعاينة الحاليين. طُبّق التغيير على النسخة الأحدث من `main` بعد التحقق من أنها تحتوي إصلاحات مرحلة 02 الحديثة، ولم تُستبدل بتعديلات الأرشيف الأقدم.

تبقى صلاحية بناء APK/اختبار جهاز Android خارج بيئة Sandbox الحالية لغياب Android SDK/جهاز؛ تسليم المصدر والاختبارات لا يثبت artifact native.

## 2026-11-07 — 04-hardening: دفعة حماية السحابة والمرفقات والنماذج والخادم

أضيف timeout قابلًا للضبط بحدود آمنة لطلبات Gemini/OpenAI/Anthropic/OpenRouter مع الحفاظ على AbortSignal، وحد إجمالي 64MiB للمرفقات إلى جانب حد الملف الفردي، والتحقق من URI المحلي قبل قراءة bytes، وحفظ ترتيب النصوص المستخرجة عند تكرار أسماء الملفات. أصبح حذف نموذج GGUF يحذف الملف الذي يملكه التطبيق بعد تحرير الجلسة. غُيّر الاستماع الافتراضي للخادم المحلي إلى 127.0.0.1، مع إبقاء فتح LAN اختيارًا صريحًا ومصادقة إلزامية له.

الدليل: TypeScript ناجح، 154 اختبارًا ناجحًا، اختبار مصادقة قديم متخطى، وLint بلا أخطاء مع 27 تحذيرًا قائمًا.
