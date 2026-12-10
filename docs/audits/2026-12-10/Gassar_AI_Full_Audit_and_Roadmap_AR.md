# تقرير الفحص الكامل وخطة الإصلاح — Gassar.AI

**تاريخ الفحص:** 10 ديسمبر 2026
**الفرع:** `main`
**آخر commit مفحوص:** `da3e2b3` — `fix: stop generation safely and validate Arabic speech`
**المستودع:** `asammm7-blip/manus-gassar.Ai`

## 1. الملخص التنفيذي

Gassar.AI تطبيق مساعد ذكاء اصطناعي عربي مبني على Expo SDK 57 وReact Native، مع مسارين رئيسيين: نماذج GGUF محلية عبر `llama.rn`، ونماذج سحابية بمفاتيح المستخدم لمزودي Gemini وOpenAI وAnthropic وOpenRouter. توجد أيضًا محادثات محلية، مرفقات، استخراج نصوص عربية، STT/TTS، خادم HTTP محلي، مصادقة OAuth/جلسات، ووحدة Android لقياس الجهاز وتشغيل الخدمة الأمامية.

الحالة الحالية **جيدة على مستوى المصدر والاختبارات الوحدية، لكنها غير جاهزة بعد كإصدار Android إنتاجي موثوق أو كخدمة تتعامل مع بيانات حساسة دون معالجة الفجوات التالية**:

1. لا يوجد في المستودع أو نتائج الفحص دليل APK/AAB ناجح ومثبت على جهاز Android فعلي. نجاح `prebuild` وTypeScript لا يثبت نجاح Kotlin/Gradle أو `llama.rn` أو STT/TTS أو foreground service.
2. توجد فجوة بين واجهات المصادقة المحلية وbackend OAuth/قاعدة البيانات؛ شاشة المصادقة المحلية تخزن المستخدم محليًا، بينما backend يملك مسارات OAuth وجداول مستخدمين منفصلة ولا توجد مزامنة منتج مكتملة للمحادثات.
3. بعض السجلات التشخيصية تطبع أجزاء من session token، معلومات المستخدم، headers، Set-Cookie، عناوين URL، ورسائل أخطاء مزودين. يجب منع ذلك في release لأن السجلات قد تكون قابلة للقراءة من أدوات التطوير أو منصات التجميع.
4. مفاتيح النماذج السحابية محمية على native، وعلى الويب تستخدم تخزين جلسة/تبويب وفق آخر الإصلاحات، لكن إرسال Gemini عبر query parameter يعرّض المفتاح لظهوره في URL والسجلات والبروكسيات؛ ينبغي نقله إلى header أو وسيط backend.
5. المرفقات أصبحت أكثر صرامة، لكن ما زالت دورة الملكية الدائمة، حذف الملفات بعد حذف المحادثة، ميزانية الرموز، هوية المرفق، ومعالجة الروابط/الملفات الكبيرة بحاجة إلى إغلاق جذري.
6. الخادم المحلي يملك Bearer auth وحدودًا جيدة مبدئيًا، لكنه HTTP غير مشفر، وCORS عام، وتوافق OpenAI/Ollama جزئي، ولا توجد حماية تشغيلية كافية ضد الاستخدام الخاطئ على شبكة غير موثوقة.
7. ملف `docs/IMPLEMENTATION_STATUS.json` قديم بالنسبة إلى آخر commit: آخر تحديث فيه 7 نوفمبر 2026 ويعلن 62 بندًا pending، لذلك لا يصح استخدامه وحده كحالة إصدار حالية قبل تحديثه.

**الحكم:** المشروع قابل للاستمرار والتطوير، وليس مشروعًا شكليًا. الأولوية ليست إضافة ميزات كثيرة فورًا؛ الأولوية هي تثبيت عقود الملكية والطلبات والبيانات، ثم إثبات المسارات الأصلية على جهاز Android، ثم إطلاق ميزات المنتج السحابية/المتزامنة فوق أساس قابل للمراقبة والتراجع.

## 2. نطاق الفحص والمنهجية

تم سحب المستودع كاملًا إلى:

`/home/ubuntu/manus-gassar.Ai`

تمت مراجعة بنية المشروع، سجل Git، ملفات TypeScript/TSX/JavaScript/Python/SQL/Markdown والإعدادات والاختبارات، مع التركيز على الملفات التنفيذية ومسارات الإنتاج. بلغ الجرد 205 ملفات تقريبًا خارج `.git`، من بينها 108 ملفات TypeScript، و37 TSX، و28 Markdown، وملفات native Kotlin وإعدادات Expo وDrizzle وCI.

تم تنفيذ الآتي:

- تثبيت الاعتماديات من `pnpm-lock.yaml` باستخدام `pnpm install --frozen-lockfile --ignore-scripts`.
- `pnpm check`: ناجح.
- `pnpm test`: **27 ملف اختبار و208 اختبار ناجح**.
- `pnpm test:sync`: **40 اختبارًا ناجحًا**.
- `pnpm lint`: ناجح، مع تحذير Node واحد بسبب عدم تحديد `type: module` في `package.json`.
- `pnpm build`: نجح؛ أنشأ `dist/index.js` بحجم 24.4 KB، وشغّل قبله `expo prebuild --clean` بنجاح. لم تُعدّل ملفات Git المتتبعة، والمجلدان `android/` و`ios/` مولدان ومهملان وفق `.gitignore`.
- `git diff --check`: ناجح.
- `pnpm audit --prod --audit-level=moderate`: لم يكتمل بسبب نفاد ذاكرة Node أثناء تحليل شجرة الاعتماديات؛ هذه فجوة تحقق وليست نتيجة ثغرات مثبتة.
- تمت مقارنة الحالة الحالية مع التدقيقات السابقة الموجودة في `docs/audits/2026-11-07/` و`docs/audits/2026-11-11/`.

## 3. خريطة المعمارية الحالية

### العميل والواجهة

- `app/`: مسارات Expo Router للشاشة الرئيسية، المحادثة، النماذج، الإعدادات، المصادقة، الصوت وOAuth.
- `components/`: قوائم النماذج والمرفقات، رسائل Markdown، أفعال الرسائل، الدرج الجانبي، ونوافذ تقدم التحميل.
- `lib/chat-context.tsx`: طبقة الربط القديمة/الحالية لواجهة الدردشة، وتستخدم controller/repository وطلبات النموذج.
- `src/chat/`: `chat-controller` و`chat-data` و`chat-repository` و`request-builder` وbackup وstream pacing.

### الذكاء الاصطناعي

- `lib/local-model-manager.ts` و`src/ml/gguf-runtime.native.ts`: تشغيل GGUF محليًا عبر `llama.rn`.
- `lib/cloud-model-service.ts`: محولات مزودي Gemini/OpenAI/Anthropic/OpenRouter، streaming، مهلة وإعادة محاولة جزئية.
- `lib/mock-model-service.ts`: نموذج تطوير واضح المصدر، لكنه يجب ألا يظهر للمستخدم النهائي إلا بوضع تطوير/تجريبي معلن.

### المرفقات والصوت

- `lib/attachment-service.ts` و`src/attachments/attachment-policy.ts`: التحقق، القراءة، استخراج النص، وحدود الأحجام.
- `lib/document-extractor.ts`: استخراج TXT/PDF وDOCX/PPTX/XLSX بإمكانات محلية جزئية.
- `lib/speech-engine-service.ts` و`lib/tts-service.ts`: تحديد جاهزية STT وقراءة النص عبر محرك النظام.

### الخادم والبيانات

- `lib/local-model-server.ts`: خادم TCP محلي بواجهات OpenAI/Ollama جزئية.
- `packages/gassar-device-telemetry/`: وحدة Android native للخدمة الأمامية والقياسات.
- `server/`: Express وtRPC وOAuth وDrizzle وطبقات storage/LLM؛ المخطط الحالي يحتوي على جدول `users` أساسًا.
- التخزين المحلي للمحادثات والمفاتيح منفصل عن قاعدة بيانات backend ولا توجد طبقة مزامنة محادثات مكتملة.

## 4. النتائج التفصيلية حسب الأولوية

### P0 — مانع إطلاق عام

#### P0-1: غياب إثبات إصدار Android أصلي

**الدليل:** `README.md:5,24,64-66` يذكر أن المشروع لا يعمل عبر Expo Go وأن الميزات الحرجة native. `app.config.ts:104-111,152-161` يربط `llama.rn` ويقصر Android على `arm64-v8a`. `eas.json` يعتمد صورة `latest` ولا يثبت صورة أدوات/NDK محددة.

**المشكلة:** نجاح TypeScript و208 اختبار لا يثبت JNI أو Gradle أو Hermes أو native module autolinking أو تحميل GGUF أو foreground service. لا يوجد artifact موثق مرتبط بـSHA الحالي ولا اختبار جهاز.

**الإصلاح:** إنشاء بوابة release تنتج APK preview وproduction على SHA ثابت، تحفظ metadata للأدوات، وتنفذ smoke tests على جهاز arm64: بدء التطبيق، استيراد GGUF، تفعيل/تفريغ، توليد، إلغاء، STT/TTS، المرفقات، تشغيل/إيقاف الخادم المحلي، وعودة التطبيق من الخلفية.

#### P0-2: احتمال تسريب أسرار عبر السجلات

**الدليل:** `lib/_core/api.ts:35,46-57` يطبع URL وresponse headers وSet-Cookie وerror body. `lib/_core/auth.ts:25-27,45` يطبع أجزاء من session token. `app/oauth/callback.tsx:24-31,56,89,121-140,179-207` يطبع معلومات OAuth والمستخدم. توجد أيضًا رسائل خام كثيرة في `server/_core` و`lib`.

**الأثر:** قد يظهر session token أو cookie أو code أو بيانات شخصية في logcat أو أدوات التجميع أو سجلات CI/devtools.

**الإصلاح:** بناء `redactedLogger` بمستويات development/release، منع قيم headers والرموز والـURL الحساسة، اعتماد `requestId` وstatus وprovider فقط، واختبار آلي يمرر fixtures تحتوي token/code/cookie ويثبت عدم ظهورها في السجل.

#### P0-3: نقل مفتاح Gemini في query string

**الدليل:** `lib/cloud-model-service.ts:346,400` يبني URL بصيغة `...?key=${apiKey}`.

**الأثر:** URL قد يظهر في سجلات proxy أو أدوات الشبكة أو رسائل الخطأ. حتى لو كان المفتاح مخزنًا بأمان على الجهاز، يظل مسار النقل غير مناسب.

**الإصلاح:** استخدام header الرسمي إن كان مدعومًا للمسار المختار، أو تمرير الطلب عبر backend/edge proxy لا يسجل المفتاح ولا يعيده للعميل. أضف اختبارًا يمنع ظهور المفتاح في URL أو رسائل الخطأ.

### P1 — إصلاح قبل beta واسعة

#### P1-1: دورة حياة GGUF تحتاج معاملة single-flight

**الدليل السابق والحالي:** `lib/local-model-manager.ts`، ومسارات التفعيل/التفريغ في `src/chat/chat-controller.ts` و`lib/chat-context.tsx`. سجل التدقيق السابق وثق سباقات التهيئة، تفعيل نموذج بعد حذفه، وتفريغ نموذج أثناء التوليد.

**الإصلاح:** مدير lifecycle واحد يملك `desiredModelId` وepoch وmutex/queue؛ كل `activate/deactivate/generate/stop/delete` يمر عبره. لا يتم تهيئة نموذج جديد قبل ضمان تفريغ القديم أو إثبات قدرة الذاكرة. كل نتيجة تحمل `requestId/modelId/epoch` ويُرفض commit المتأخر.

#### P1-2: ذاكرة النموذج لا تُقاس بحجم GGUF فقط

**الدليل:** `src/ml/model-safety.ts` و`lib/local-runtime-config.ts` يقدمان تقديرات، لكن القبول النهائي يجب أن يشمل RSS/PSS، KV cache، context، batch، projector وGPU backend.

**الإصلاح:** admission policy مرتبطة بذاكرة الجهاز الحرة، حجم الملف، نوع quantization، `n_ctx` و`n_batch` وprojector، مع هامش أمان. امنع النسخ قبل فحص المساحة، وحرر النموذج السابق قبل تهيئة التالي عندما يلزم. سجّل peak memory وTTFT وtokens/s والحرارة في اختبار الجهاز.

#### P1-3: ملكية الملفات والمرفقات غير مكتملة

**الدليل:** `lib/attachment-service.ts:116-129` يربط النص المستخرج باسم الملف لا بمعرف ثابت. `lib/chat-context.tsx` وطبقات التخزين تحفظ مراجع URI، لكن لا توجد ملكية دائمة موحدة وحذف مضمون عند حذف المحادثة.

**الإصلاح:** `attachmentId` وhash وartifact path مملوك للتطبيق، staging ثم commit ذري، rollback عند الفشل، cleanup عند حذف الرسالة/المحادثة والحساب، وmigration للمرفقات القديمة. يمنع الاسم المكرر سقوط محتوى مستند.

#### P1-4: لا توجد ميزانية tokens موحدة

**الدليل:** تقليم المرفقات والحوار يتم بأحرف/عدد رسائل، بينما `llama.rn` والمزود السحابي يملكان حدود سياق مختلفة. `lib/attachment-service.ts:136-168` يقسم حسب الأحرف، و`lib/cloud-model-service.ts` يعيد نتيجة typed جزئيًا فقط.

**الإصلاح:** `ContextBudget` موحد يحسب system + history + attachments + requested output، مع tokenizer/تقدير محافظ حسب backend، ويعيد `truncated`, `blocked`, `usage`, `model`, `finishReason`. يجب إظهار ما تم استبعاده بدل إعلان نجاح كامل.

#### P1-5: مسار المصادقة والهوية مزدوج

**الدليل:** `lib/auth-service.ts` يوفر حسابات محلية في AsyncStorage، بينما `server/_core/oauth.ts` و`server/db.ts` يعتمدان OAuth وMySQL وجدول `users`. `server/routers.ts` لا يحتوي feature routers للمحادثات أو المزامنة، و`drizzle/schema.ts:27` يترك TODO للجداول.

**الأثر:** المستخدم قد يظهر مصادقًا محليًا دون جلسة backend، ولا توجد ملكية سحابية للمحادثات أو مزامنة بين الأجهزة.

**الإصلاح:** تحديد منتج واضح: إما local-first بلا ادعاء مزامنة، أو هوية موحدة. في خيار المزامنة: session lifecycle وrefresh/revocation، جداول conversations/messages/attachments/settings، authorization per user، conflict resolution، وتشفير طرفي إن كان الوعد بالخصوصية يتطلبه.

#### P1-6: `POST /api/auth/session` يعيد استخدام Bearer كـcookie طويلة

**الدليل:** `server/_core/oauth.ts:151-168` يأخذ Bearer token ويضعه مباشرة في cookie لمدة سنة. `lib/_core/api.ts:141-154` يستدعي المسار.

**المشكلة:** توحيد token/cookie بهذه الطريقة يزيد أثر تسريب token ويصعب revocation والتدوير.

**الإصلاح:** exchange قصير العمر إلى session identifier opaque مخزن/قابل للإبطال، cookie `HttpOnly; Secure; SameSite` حسب البيئة، تدوير وتعطيل الجلسة عند logout، وعدم طباعة أي قيمة منها.

#### P1-7: الخادم المحلي HTTP وCORS عام

**الدليل:** `lib/local-server-protocol.ts:41-49` يرسل `Access-Control-Allow-Origin: *`. `lib/local-model-server.ts:263-274` يستخدم HTTP، و`local-server-settings.ts:17-23` يسمح bind محليًا أو `0.0.0.0` مع Bearer.

**الأثر:** أي صفحة/تطبيق داخل الشبكة قد يحاول الاتصال؛ Bearer يقلل الخطر لكنه ليس TLS ولا يثبت هوية العميل. الخادم مناسب لشبكة موثوقة فقط.

**الإصلاح:** إبقاء loopback هو الافتراضي، إظهار تحذير قوي عند LAN، تقليل CORS إلى origin/allowlist أو تعطيله افتراضيًا، تدوير token، rate limit، timeout/backpressure، وTLS أو قناة آمنة عند الحاجة الخارجية. يجب رفض `requireAuth=false` مع LAN كما هو حاليًا، مع اختبار قبول ذلك.

#### P1-8: إدارة أخطاء السحابة وعدم مساواة المزودين

**الدليل:** `lib/cloud-model-service.ts` يملك timeout/retry، لكن اختلاف response schemas وstreaming وthinking والمرفقات بين providers يحتاج عقدًا موحدًا. Anthropic يتطلب سياسة web مختلفة عن native، وcatalog ثابت لا يثبت أن النموذج متاح للحساب.

**الإصلاح:** `ProviderAdapter` typed لكل مزود، حالات `missing_key/unauthorized/rate_limited/overloaded/unsupported/partial/cancelled`, catalog متحقق، وعدم fallback إلى نجاح وهمي أو mock. demo/mock يجب أن يحمل provenance واضحًا ولا يحفظ كاستجابة إنتاجية.

### P2 — جودة وتجربة واستقرار

#### P2-1: STT/TTS يحتاج مدير جلسة وملكية

**الدليل:** `lib/tts-service.ts` و`components/assistant-message-actions.tsx` يتعاملان مع queue ومقاطع الرد. سجل التدقيق السابق وثق أن stop قد يلغي المقطع الحالي بينما تستمر المقاطع التالية، وأن pause قد يكون label دون قدرة حقيقية حسب Android.

**الإصلاح:** TTS session manager بجيل ومالك، إلغاء كل المقاطع قبل `stop`, تجاهل callbacks القديمة، وعدم إظهار pause إلا عند دعمه فعليًا. في STT: منع التداخل، تثبيت `draftId`, التعامل مع partial/final، وطلب الإذن/اللغة/المحرك كحالات مستقلة.

#### P2-2: شاشة الصوت ليست دورة محادثة كاملة

**الدليل:** `app/voice/index.tsx` تحتوي مسار التسجيل/التفريغ، لكن يجب إثبات استقبال رد المساعد وإظهاره ونطقه من الشاشة نفسها.

**الإصلاح:** إما إعادة تسمية الشاشة إلى إملاء صوتي بحدود صادقة، أو تنفيذ flow: تسجيل → مراجعة → إرسال → رد → تشغيل/إيقاف/إعادة تشغيل، مع حالات loading/error/cancel.

#### P2-3: توافق API المحلي جزئي وغير مصرح بما يكفي

**الدليل:** `lib/local-model-server.ts:590-839` يطبق مسارات محددة ويقبل مجموعة محدودة من الحقول. يجب أن تكون الخيارات غير المدعومة مرفوضة بوضوح بدل تجاهلها، وأن تكون `finish_reason`, usage, cancellation, SSE/NDJSON دقيقة.

**الإصلاح:** schema validation لكل endpoint، whitelist للخيارات، 4xx للحقول غير المدعومة، وثائق OpenAPI صغيرة مع أمثلة curl وSDK tests.

#### P2-4: بيانات التطبيق وتفضيلاته متعددة المصادر

**الدليل:** `lib/model-settings-storage.ts` و`lib/chat-context.tsx` و`app/model-settings/index.tsx` تتشارك الإعدادات، لكن يجب أن يكون لكل provider/model مصدر حقيقة واحد typed versioned. سجل الحالة يذكر أن بعض samplers المتقدمة معطلة حتى دعم backend.

**الإصلاح:** schema versioned للهجرة، model-specific settings، validation لـNaN/ranges، إظهار فشل الحفظ، وربط كل قيمة بما يستهلكه `llama.rn` أو adapter السحابي. لا تعرض control فعالًا إن لم يؤثر فعليًا.

#### P2-5: قابلية الوصول والـRTL تحتاج اختبار جهاز

**الدليل:** الواجهة عربية وRTL، لكن `docs/audits` السابقة وثقت قياسات ثابتة ونقص اختبارات access/focus/keyboard. اختبارات `chat-stage02-ui.test.ts` تعتمد mocks واسعة ولا تعادل تفاعل Native.

**الإصلاح:** اختبارات Android فعلية للشاشات الرئيسية، لوحة المفاتيح، back gesture، landscape/شاشات صغيرة، font scaling، TalkBack، touch targets، والـRTL مع نص عربي/إنجليزي مختلط.

### P3 — تحسينات ومنتج

- بحث كامل داخل المحادثات، تثبيت/مفضلة/أرشفة تعمل بصريًا وبيانيًا.
- فروع محادثة حقيقية للتحرير وإعادة التوليد بدل تعديل الذيل فقط.
- تصدير/استيراد مع attachments ownership وschema migrations مكتملة.
- RAG اختياري للمستندات الكبيرة بدل إرسال النص كله إلى prompt.
- قياس تكلفة المزود، tokens وlatency لكل طلب، ولوحة تشخيص للمستخدم دون أسرار.
- إدارة نماذج: checksum، مصدر موثق، استئناف download، حذف فعلي، orphan cleanup، compatibility matrix وmmproj pairing.
- سياسة ترخيص رسمية؛ `README.md:190-192` يذكر عدم وجود ملف ترخيص رسمي.
- إزالة `server/README.md` المولّد/المكرر إذا لم يكن مصدرًا مقصودًا، أو تحديثه تلقائيًا كي لا يبقى يحتوي أمثلة TODO قديمة.

## 5. التناقضات والنواقص في الوثائق والإعدادات

1. `README.md` يذكر أرقام اختبارات قديمة (159) بينما الحالة الحالية 208؛ يجب توليد أرقام الحالة من CI أو تحديثها مع كل release.
2. `docs/IMPLEMENTATION_STATUS.json` آخر تحديث 7 نوفمبر 2026، وbaseline فيه لا يطابق HEAD الحالي؛ يجب تحديثه أو وسمه صراحة كأرشيف.
3. `app.config.ts` يذكر `appSlug: "gassar-asus"` و`expoOwner: "asam_asus"` بينما المستودع هو `asammm7-blip/manus-gassar.Ai`. يجب توثيق ملكية Expo الفعلية والتحقق من `projectId`.
4. `eas.json` يستخدم `image: "latest"`؛ هذا غير قابل لإعادة الإنتاج بما يكفي لإصدار حساس. ثبت صورة SDK/NDK/Node أو سجل digest/build metadata.
5. `pnpm build` يشغّل `prebuild --clean` ضمنيًا؛ هذا مناسب في بيئة بناء نظيفة لكنه خطر على مطور يتوقع build غير هدّام. افصل `build:server` عن `prebuild`، واجعل `prebuild` أمرًا صريحًا.
6. `eslint.config.js` يستخدم ESM من دون `type: module` في `package.json`؛ أضفه أو استخدم `eslint.config.mjs` لإزالة التحذير.
7. `pnpm audit` يحتاج مسارًا منخفض الذاكرة أو أداة بديلة في CI؛ لا ينبغي أن يكون فشل الذاكرة هو نتيجة الأمن الوحيدة.
8. لا يوجد `.env.example` واضح يصف `DATABASE_URL`, `JWT_SECRET`, `OAUTH_SERVER_URL`, `OWNER_OPEN_ID`، ومتغيرات Forge؛ يجب إضافة مثال بلا أسرار.
9. مسار قاعدة البيانات لا يملك migrations كافية لميزات المنتج؛ الموجود أساس users فقط.

## 6. خطة التنفيذ المقترحة

### المرحلة 0 — تثبيت الحالة وحماية الإصدار (يومان إلى 3 أيام)

- تحديث `README.md` و`docs/IMPLEMENTATION_STATUS.json` وتسجيل HEAD الحالي والاختبارات الفعلية.
- إنشاء `docs/RELEASE_GATES.md` يفرق بين source-tested وnative-tested وproduction-ready.
- فصل `pnpm build:server` عن `prebuild --clean`، وإضافة `pnpm verify` يجمع check/test/sync/lint/diff-check.
- تثبيت Node/pnpm/EAS/Android image وإضافة `.env.example`.
- إضافة فحص أسرار عبر `gitleaks` أو بديل CI، ومنع ملفات `.env`, tokens, keystores وlogs.

**معيار القبول:** تشغيل `pnpm verify` نظيف على جهاز CI جديد، وكل artifact يذكر commit SHA، ولا يطبع أي secret fixture.

### المرحلة 1 — إزالة تسريب السجلات وتقوية الجلسات (3 إلى 5 أيام)

- إنشاء logger مركزي redacted.
- إزالة token/code/cookie/header/body/URL الحساسة من `lib/_core/api.ts`, `lib/_core/auth.ts`, `app/oauth/callback.tsx` وserver logs.
- استبدال session token في cookie بمعرف جلسة opaque قابل للإبطال، مع تدوير وانتهاء واختبار logout.
- إضافة rate limit وrequest IDs ورسائل خطأ عامة للعميل، وتسجيل التفاصيل داخليًا بعد التنقيح فقط.
- نقل Gemini key من query إلى header أو proxy آمن، وإضافة اختبار يمنع ظهوره في URL/log/error.

**معيار القبول:** فحوص static وunit لا تجد أنماط token في logs، وintegration auth يثبت 401/403/logout/expiry/revocation.

### المرحلة 2 — توحيد الدردشة والطلبات والبيانات (أسبوع)

- جعل `ChatController` و`ChatRepository` المصدر الوحيد للحالة.
- typed request lifecycle: `accepted`, `preparing`, `generating`, `completed`, `cancelled`, `failed`.
- كل request يحمل conversationId/messageId/modelId/epoch، ولا يقبل commit متأخر.
- حفظ settings per provider/model بإصدار schema ومهاجرات.
- `ContextBudget` موحد للسياق والمرفقات، مع provenance وusage وfinishReason.
- إكمال فروع التحرير وإعادة التوليد أو توثيق أنها غير مدعومة.

**معيار القبول:** اختبارات تداخل A/B، تبديل النموذج، إلغاء أثناء كل await، إعادة توليد مع مرفق، فشل شبكة، restart/hydration، وعدم فقدان المسودة.

### المرحلة 3 — إدارة GGUF والملفات (أسبوع إلى أسبوعين)

- lifecycle queue/single-flight وdesired state.
- admission policy للقرص والذاكرة والـcontext/projector.
- import staging/rollback/checksum/atomic commit.
- `attachmentId` وhash وownership وcleanup وorphan repair.
- فصل displayName عن original filename/format.
- تفعيل projector pairing والتحقق من ABI/capability قبل النسخ أو التفعيل.

**معيار القبول:** لا يوجد نموذج يتفعل بعد حذفه، لا يوجد نموذجان نشطان بلا إثبات، لا تبقى ملفات orphan بعد الفشل/الحذف، ورفض النموذج غير الملائم يحدث قبل استهلاك المساحة.

### المرحلة 4 — المرفقات وRAG (أسبوع إلى أسبوعين)

- adapters typed لـImagePicker/DocumentPicker/Audio/Video تحفظ `fileName/fileSize/mimeType` الصحيح.
- قارئ native/web منفصل بدل الاعتماد الأعمى على `expo-file-system/legacy`.
- MIME sniffing وتحقق signature، scheme allowlist، وعدم فتح/جلب الرابط قبل التحقق.
- حدود فردية ومجمعة، streaming أو استخراج دفعات، وإلغاء حقيقي.
- RAG اختياري للمستندات الكبيرة مع chunks وhash وcitations؛ عدم إرسال كامل الملف تلقائيًا إلى كل مزود.

**معيار القبول:** ملفات بنفس الاسم لا تتداخل، الملفات الكبيرة لا تُقرأ كاملة، النص المستبعد معلن، والـURL غير المسموح لا يفتح ولا يُجلب.

### المرحلة 5 — مزودو السحابة بعقد موحد (أسبوع)

- تعريف `ProviderAdapter` و`GenerationResult` و`ProviderError` موحدين.
- إزالة أي fallback محاكاة من production أو وضعه خلف flag تطوير واضح.
- catalog verified مع model capabilities تاريخية ومصدرها.
- body builders منفصلة لـGemini/OpenAI/Anthropic/OpenRouter، واختبارات request/response/stream لكل مزود.
- retries فقط للأخطاء العابرة، مع backoff وRetry-After وAbortSignal.
- سياسة web/native واضحة للمفاتيح والتخزين والـCORS.

**معيار القبول:** 401/403/404/429/5xx/timeout/cancel/partial تعطي حالات صحيحة، ولا تحفظ استجابة ناجحة عند فشل أو mock غير معلن.

### المرحلة 6 — الخادم المحلي الآمن (أسبوع)

- loopback افتراضي، LAN opt-in مع تحذير وموافقة.
- CORS allowlist بدل `*`، token rotation، rate limits، max concurrent requests، backpressure.
- schema validation للطلبات والخيارات، ورفض unsupported options بـ4xx.
- usage/finish_reason/stream termination دقيقة.
- اختبارات عميل OpenAI/Ollama حقيقية، واختبار socket close وtimeout وpause/stop.
- تقييم الحاجة إلى TLS أو قناة pairing آمنة قبل إعلان الوصول عبر LAN.

**معيار القبول:** لا طلب بلا auth على LAN، لا احتكار للاتصال، لا stream عالق، ولا بيانات telemetry قديمة تعرض كحالية.

### المرحلة 7 — Android native وQA (أسبوع إلى أسبوعين)

- EAS build preview مرتبط بـSHA وصورة ثابتة.
- اختبار arm64 على جهازين مختلفين في RAM/Android API.
- سيناريوهات lifecycle: cold start، background/foreground، low memory، rotation، back، notification permission، foreground service.
- اختبار `llama.rn` الحقيقي بنموذج صغير وmodel vision مع mmproj، ثم اختبار نموذج أكبر ضمن حدود آمنة.
- اختبار STT/TTS بالعربية: إذن، محرك غير مثبت، offline، partial/final، stop/pause، وvoices.
- فحص APK/AAB: ABI، native libs، permissions، 16KB alignment، startup وcrash logs.

**معيار القبول:** artifact قابل للتثبيت، smoke suite ناجح، لا crash أو تسريب token في logcat، وتوثيق الأجهزة والإصدارات والقياسات.

### المرحلة 8 — ميزات المنتج والتزامن (بعد إغلاق P0/P1)

- قرار صريح local-first أو cloud sync.
- إن اختيرت المزامنة: جداول وAPI للمحادثات/الرسائل/المرفقات/settings، authorization، conflict resolution، encrypted backup، وحذف GDPR-style عند طلب المستخدم.
- بحث وتصنيف وفروع محادثات، مشاركة آمنة، analytics اختيارية بلا محتوى.
- Marketplace/catalog للنماذج مع checksum ومصادر مرخصة.
- سياسة ترخيص وتوثيق privacy model وحدود الخادم المحلي.

## 7. قائمة اختبارات القبول النهائية

### الدردشة

- إرسال طلبين من محادثتين مختلفتين مع تأخير متعمد؛ لا ينتقل أي رد إلى المحادثة الخطأ.
- ضغط الإرسال مرتين؛ ينتج request واحد فقط.
- إلغاء أثناء قراءة مرفق، تهيئة النموذج، انتظار الشبكة، streaming، وTTS.
- إعادة التوليد والتحرير يحافظان على السؤال والمرفق والسياق والفروع.
- no-save يمنع كل الكتابات، بما فيها feedback/title/regenerate/attachments، ولا يبقى شيء بعد restart.

### النماذج المحلية

- اسم عربي طويل وامتداد `.gguf` يبقى صالحًا بعد الاستيراد والاستعادة.
- حذف النموذج يحذف artifact المملوك للتطبيق ولا يحذف الأصل الخارجي.
- تفعيل A ثم B بسرعة لا يترك سياقًا يتيمًا أو يحرر السياق الخطأ.
- نقص الذاكرة/المساحة يمنع النسخ أو التفعيل برسالة مفهومة.
- إلغاء التهيئة يمنع completion أو commit المتأخر.

### السحابة والمفاتيح

- المفتاح لا يوجد في localStorage الدائم على الويب ولا في URL أو logs.
- 401/403/429/5xx/timeouts/cancel تظهر كحالات دقيقة.
- كل provider يرسل body الصحيح للمرفقات وsystem/history/streaming.
- mock/demo لا يُعرض كاستجابة مزود حقيقي.

### المرفقات

- الصورة تُرسل pixels فقط عند دعم vision/projector الحقيقي.
- ملفان بالاسم نفسه يحافظان على محتواهما منفصلين.
- MIME مزور أو scheme غير مسموح يرفض قبل القراءة.
- حجم فردي أو إجمالي زائد لا يؤدي إلى base64/قراءة كاملة.
- حذف محادثة ينظف artifacts المملوكة لها دون المساس بملفات المستخدم الأصلية.

### الخادم المحلي

- bind loopback وLAN يعملان حسب السياسة، وLAN بلا auth مرفوض.
- CORS غير عام افتراضيًا.
- الاتصال يغلق أثناء التوليد فيوقف الطلب ويحرر الموارد.
- stream ينتهي برسالة صحيحة، والـtimeout لا يترك model busy.
- الخيارات غير المدعومة ترفض بوضوح بدل تجاهلها.

## 8. الخلاصة والقرار المقترح

لا أوصي الآن بإعلان التطبيق «جاهزًا للإطلاق العام». أوصي بإصدار داخلي/alpha مشروط بعد إغلاق P0-1 إلى P0-3، ثم beta محدودة بعد مراحل 1 إلى 4 وإثبات جهاز Android. الاختبارات الحالية نقطة قوة حقيقية: **208/208 Vitest و40/40 sync وTypeScript وlint وserver build ناجحة**، لكنها اختبارات مصدر وليست بديلًا عن native QA.

الترتيب الصحيح هو: **الأمن والسجلات والجلسات → ملكية الدردشة والطلبات → lifecycle وذاكرة GGUF → المرفقات وميزانية السياق → مزودو السحابة → الخادم المحلي → Android QA → المزامنة والميزات التجارية**. هذا يقلل إعادة العمل ويمنع بناء مزايا ظاهرية فوق عقود غير ثابتة.

هذا التقرير لا يمثل اختبار اختراق شاملًا ولا يثبت خلو التبعيات أو native engine من العيوب؛ يلزم بعد إغلاق الخطة اختبار أمني مستقل، فحص تبعيات قابل لإعادة الإنتاج، واختبار Android فعلي موثق.
