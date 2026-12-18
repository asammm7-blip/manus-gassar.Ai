# GAI-20261218-09 — تثبيت عقد دورة حياة Expo Module

- **Task ID:** `GAI-20261218-09`
- **المالك:** الوكيل 09 — Android الأصلي
- **الأولوية:** `P2`
- **الحالة:** `NOT_STARTED`
- **SHA المرجعي:** `ef87150c92c58a2ec0dc1ecb62b3599acd84cb41`
- **القفل:** `agents/locks/2026-12-18-GAI-20261218-09-agent-09-android-lifecycle-audit.lock.md`

## سبب المهمة

يربط `GassarDeviceTelemetryModule` callbacks للخدمات الأصلية في `OnCreate`، ويفصلها في `OnDestroy`. الاختبار الحالي يغطي بدء وإيقاف الخدمة وإرجاع `Unit`، لكنه لا يثبت أن callbackين `onServerAction` و`onVoiceAction` يُفرغان عند تدمير وحدة Expo.

## النطاق

أضف اختبار عقد مصدرّي يثبت وجود تعيين callbackين في `OnCreate` وتعيين `null` لهما في `OnDestroy`. تحقق من أن الأحداث لا تبقى مرتبطة بدورة حياة وحدة قديمة. لا تغير Kotlin أو Manifest أو الصلاحيات أو Gradle إلا إذا كشف الاختبار عيباً فعلياً.

## معايير القبول

يغطي الاختبار تعيين callbackين وتحريرهما، وتنجح الاختبارات المستهدفة و`pnpm verify` و`git diff --check`. لا بناء APK/AAB أو اختبار جهاز ضمن التشغيل المجدول؛ تبقى دورة حياة Expo والخدمات الأصلية بحاجة إلى تحقق Android يدوي لاحقاً.
