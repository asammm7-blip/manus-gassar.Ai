# أساس المحادثة الصوتية الأصلي — 2026-12-12

## ما أُضيف

- `GassarVoiceService` خدمة Android foreground حقيقية ومحدودة النطاق لجلسة بدأها المستخدم.
- إشعار دائم واضح مع زر إيقاف صريح، وعدم إعادة التشغيل التلقائي (`START_NOT_STICKY`).
- `AudioFocus` باستخدام `USAGE_VOICE_COMMUNICATION`، مع تحرير التركيز عند الإيقاف أو تدمير الخدمة.
- جسر Expo Modules API صريح: `startVoiceService(sessionId)` و`stopVoiceService()` و`isVoiceServiceActive()` وأحداث `onVoiceAction`.
- تعريف `FOREGROUND_SERVICE_MICROPHONE` و`RECORD_AUDIO` و`POST_NOTIFICATIONS` ضمن مسارات الإعداد والـmanifest.
- اختبار عقد مصدري يغطي وجود الخدمة والصلاحيات والجسر والتنظيف.

## ما لا تدّعيه هذه الشريحة

هذه الخدمة لا تنفذ تسجيل الصوت، ولا VAD، ولا Wake Word، ولا AEC/Noise Suppression/AGC، ولا Barge-in. التقاط وتحويل الكلام ما زال مملوكاً لوحدة `expo-speech-recognition`، وتحتاج مواءمة lifecycle من شاشة المحادثة الصوتية قبل ربط البدء والإيقاف بها. لذلك لا تُعد ميزة المحادثة الخلفية مثبتة على جهاز حتى يتم بناء Development Client/EAS وتجربتها على Android فعلي.

## الدليل

- `pnpm check`: ناجح.
- `pnpm test`: 292 اختباراً ناجحة في 42 ملفاً.
- `pnpm lint`: ناجح.
- `git diff --check`: ناجح.
- محاولة `./gradlew :app:compileDebugKotlin --no-daemon`: لم تبدأ عملية Kotlin لأن Android SDK غير موجود في البيئة (`ANDROID_HOME`/`sdk.dir` غير مضبوطين). هذا عائق بيئي، وليس دليلاً على نجاح البناء الأصلي أو فشله بسبب الكود.

## الخطوة التالية ذات الأولوية

1. ربط `startVoiceService` و`stopVoiceService` بدورة جلسة الصوت بعد طلب `RECORD_AUDIO` وإذن الإشعارات.
2. تنفيذ فحص Android أصلي على API 34+ ونسخة أقل من 34، بما في ذلك إيقاف الخدمة من الإشعار، فقدان Audio Focus، وإعادة فتح التطبيق.
3. تجربة EAS Development/Preview وبناء APK فعلي؛ لا يُعلن نجاح الخلفية أو الصوت قبل وجود Build ID وartifact واختبار جهاز.

## محاولة EAS

تمت محاولة `eas build --platform android --profile preview --non-interactive` باستخدام `EXPO_TOKEN` الموجود في البيئة، لكن EAS رفض قراءة المشروع `9207b8e3-9afa-4485-a990-634f42acbb04` برسالة `Entity Not Authorized`. لم يبدأ Build ID ولم يُنتج APK أو رابط artifact؛ يلزم ربط token بحساب يملك مشروع Expo هذا أو تصحيح `owner/projectId` في حساب البناء قبل إعادة المحاولة.
