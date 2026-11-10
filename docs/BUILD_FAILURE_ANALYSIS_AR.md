# تحليل فشل بناء Android — Gassar.AI

تاريخ التحليل: 2026-11-11

## النتيجة المختصرة

فشل بناء Android المحلي في بيئة Manus الحالية بسبب عدم وجود Android SDK صالح في البيئة:

```text
SDK location not found. Define a valid SDK location with an ANDROID_HOME environment variable
or by setting the sdk.dir path in android/local.properties.
```

لم يظهر في سجل Gradle خطأ Kotlin أو خطأ في وحدة `gassar-device-telemetry`؛ وصل Gradle إلى مرحلة تهيئة المشروع ثم توقف عند تحديد SDK.

## الإصلاحات التي تم تثبيتها

- نقل `gassar-device-telemetry` من `modules/` إلى `packages/` حتى لا يكتشف Expo الوحدة مرتين: مرة من مجلد الوحدات ومرة من dependency المحلية.
- توحيد `expo-constants` إلى `~57.0.23` لإزالة نسختين native مختلفتين.
- أصبح `expo-modules-autolinking verify` ناجحاً، وتظهر كل من `gassar-device-telemetry` و`expo-constants` مرة واحدة فقط.
- TypeScript والاختبارات وlint الحالية نجحت في النسخة المستقرة قبل تجربة ترقية SDK.

## Hermes في بيئة ARM64

بيئة التنفيذ الحالية `aarch64`، بينما الملف:

```text
node_modules/hermes-compiler/hermesc/linux64-bin/hermesc
```

هو executable بمعمارية `x86-64`. لذلك يفشل `expo export --platform android` عند توليد Hermes bytecode على هذه البيئة برسالة `Syntax error`.

للتشخيص المحلي فقط، ينجح التصدير باستخدام الخيار الرسمي:

```sh
pnpm exec expo export --platform android --no-bytecode --output-dir /tmp/gassar-android-js-export
```

هذا لا يعطّل Hermes في APK النهائي على EAS؛ خادم البناء المناسب يستطيع تشغيل مترجم Hermes الخاص به. كما أن `--no-bytecode` لا يثبت نجاح Gradle أو APK، بل يثبت أن حزمة JavaScript نفسها سليمة.

## تجربة ترقية SDK 57

تم اختبار الترقية في worktree معزول دون تعديل `main`. الترقية:

- نجحت في `pnpm check` بعد إضافة تعريف CSS عام.
- نجحت الاختبارات والتصدير Android مع `--no-bytecode`.
- أزالت تحذير نسخة `@expo/metro-runtime` بعد تثبيت النسخة المتوافقة.
- فشلت في `lint` بـ114 خطأ من قواعد React Compiler الجديدة، خصوصاً استعمال `useRef(...).current` أثناء render في مكونات الحركة الحالية.

لذلك لم تُنقل الترقية إلى `main`. يلزم مسار مستقل لإعادة كتابة أنماط Animated أو ضبط قواعد lint واختبار السلوك على جهاز Android قبل اعتمادها.

## ما يلزم للبناء المحلي الكامل

1. توفير Android SDK متوافق مع `compileSdk 36` و`buildTools 36.0.0` وNDK `27.1.12297006`.
2. ضبط `ANDROID_HOME` أو إنشاء `android/local.properties` يشير إلى SDK صالح.
3. تشغيل `pnpm prebuild` ثم `cd android && ./gradlew :app:assembleDebug`.
4. اختبار APK فعلياً على جهاز Development Build، خصوصاً الخدمة الأمامية والإشعارات و`llama.rn` وTTS/STT.

لا ينبغي اعتبار تصدير Web أو تصدير JavaScript Android بديلاً عن اختبار APK الأصلي.
