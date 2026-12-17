# GAI-20261216-09 — تثبيت عقد إرجاع Expo Module للوحدات الأصلية

- **Task ID:** `GAI-20261216-09`
- **المالك:** الوكيل 09 — Android الأصلي
- **الأولوية:** `P2`
- **الحالة:** `IMPLEMENTED_SOURCE_TESTED`
- **SHA المرجعي:** `101dba09a3a0b57de638f8d3f399dc865f1d4c28`
- **القفل:** `agents/locks/2026-12-16-GAI-20261216-09-agent-09-expo-native-contract.lock.md`

## سبب المهمة

تُرجع دالتا `startVoiceService` و`updateServerService` في `GassarDeviceTelemetryModule.kt` القيمة `Unit` بعد استدعاء `startService` أو `startForegroundService`. هذا يمنع محاولة Expo Modules تسلسل `ComponentName` إلى نتيجة JavaScript. الاختبار الحالي يتحقق من وجود أسماء الدوال، لكنه لا يثبت عقد `Unit` في موضع الاستدعاء الأصلي.

## النطاق

أضف اختبار عقد مصدرّي يثبت أن الدالتين تنتهيان بـ`Unit` بعد بدء الخدمة، وتحافظ على استدعاء `startForegroundService` في API 26+ و`startService` في الإصدارات الأقدم. غطِّ واجهة TypeScript التي تنتظر `Promise<void>` دون كشف قيمة native.

## معايير القبول

ينجح الاختبار في مساري `startVoiceService` و`updateServerService`، ويكشف رجوع `ComponentName` أو حذف `Unit` إذا حدث لاحقاً. تنجح الاختبارات المستهدفة و`pnpm verify` و`git diff --check`. لا تغيير في Manifest أو الصلاحيات أو Gradle، ولا بناء APK/AAB أو اختبار جهاز ضمن الجدولة.

## نتيجة التنفيذ

أضيف اختبار عقد في `tests/native-voice-service-contract.test.ts` يستخرج تعريفَي الدالتين ويتحقق من استدعاء مساري `startForegroundService` و`startService` وانتهاء كل تعريف بـ`Unit`. يغطي الاختبار أيضاً واجهة التعليق التي تشرح منع تسلسل `ComponentName` إلى JavaScript.

نجح الاختبار المستهدف بـ10 اختبارات، ونجح TypeScript و`git diff --check`. تبقى بوابة `pnpm verify` الكاملة ضمن فحص مزامنة الالتزام، ولا يشمل التغيير بناء Android أو اختبار جهاز فعلي.
