# Expo Workflows research — 2026-11-28

المصادر الرسمية التي تم الرجوع إليها:

- https://docs.expo.dev/eas/workflows/get-started/
- https://docs.expo.dev/eas/workflows/syntax/
- https://docs.expo.dev/eas/workflows/pre-packaged-jobs/

النقاط المعتمدة:

- ملفات Workflows يجب أن تكون داخل `.eas/workflows/` في جذر المشروع وبامتداد `.yml` أو `.yaml`.
- وظيفة البناء تستخدم `type: build` داخل `jobs`.
- معاملات البناء المطلوبة هي `params.platform` و`params.profile`.
- يمكن تشغيل Workflow يدوياً عبر `workflow_dispatch`.
- المشروع الحالي يملك profile باسم `preview` في `eas.json`، وهو يخرج Android APK عبر `distribution: internal` و`android.buildType: apk`.
- تم اختيار التشغيل اليدوي فقط حتى لا يستهلك كل push حصة Expo Build تلقائياً.
