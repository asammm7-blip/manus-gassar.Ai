# GAI-20261214-10 — تحرير Audio Focus على Android API 24–25

- **الأولوية:** P1 — سلامة دورة حياة الخدمة الأصلية؛ لا يثبت استغلالاً أمنياً.
- **الحالة:** `IMPLEMENTED_SOURCE_TESTED` مع `ANDROID_VALIDATION_PENDING`
- **المالك:** الوكيل 09 — Android الأصلي
- **SHA المرجعي:** `b313bce19e69b4671fba0a3fa9249bc8e811684f`

## المشكلة والدليل

يعلن التطبيق `minSdkVersion: 24`. في مسار Android الأقدم من API 26، كانت `GassarVoiceService` تمرر listener مجهولاً إلى `requestAudioFocus` ثم تستدعي `abandonAudioFocus(null)`. تحرير Audio Focus القديم يعتمد على نفس مرجع `OnAudioFocusChangeListener` الذي استُخدم عند الطلب؛ تمرير `null` لا يضمن تحرير الطلب، وقد يترك تركيز الصوت محجوزاً بعد إيقاف الخدمة على API 24–25.

## التغيير

احتفظت الخدمة بمرجع `legacyFocusListener`، وتمرر المرجع نفسه إلى `abandonAudioFocus`، ثم تمسحه بعد التحرير. لم يتغير مسار `AudioFocusRequest` في API 26+، ولا Manifest أو Gradle أو الصلاحيات أو عقد TypeScript.

## الاختبارات ومعايير القبول

- اختبار عقد `tests/native-voice-service-contract.test.ts` يثبت إنشاء المرجع وحفظه وتمريره إلى `abandonAudioFocus` ومسحه.
- `pnpm exec vitest run tests/native-voice-service-contract.test.ts` — يجب أن ينجح.
- `pnpm verify` و`git diff --check` — يجب أن ينجحا.
- لا يُشغّل Gradle أو EAS أو APK/AAB ضمن المهمة؛ يلزم تحقق جهاز Android يدوي لاحقاً على API 24/25 إن توفرت أجهزة مناسبة.

## خارج النطاق

لا تغيير لسلوك Audio Focus على API 26+، ولا تغيير لنوع foreground service أو الأذونات أو إعدادات Expo، ولا ادعاء نجاح Android فعلي بناءً على اختبارات المصدر.
