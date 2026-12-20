# قفل الوكيل 05 — تطبيع بيانات ImagePicker للمرفقات

- **Lock ID:** `GAI-20261220-05-agent-05-imagepicker-metadata`
- **Task ID:** `GAI-20261220-05`
- **الوكيل:** 05 — المرفقات واستخراج المحتوى
- **الفرع:** `main`
- **SHA البداية:** `38c380f016cf39c78953880b9b72b9489f45b9b4`
- **وقت البدء:** `2026-12-20T16:10:30+03:00 Asia/Aden`
- **وقت الانتهاء الأقصى:** `2026-12-20T16:58:00+03:00 Asia/Aden`
- **الحالة:** `ACTIVE`
- **الملفات المحجوزة:**
  - `lib/attachment-service.ts`
  - `tests/attachment-service.test.ts`
  - `agents/queue/GAI-20261220-05-imagepicker-metadata-normalization.md`
  - `agents/reports/agent-05/2026-12-20_run.md`
  - `agents/locks/2026-12-20-GAI-20261220-05-agent-05-imagepicker-metadata.lock.md`
  - `agents/locks/2026-12-20-GAI-20261220-05-main-integration.lock.md`
- **النطاق:** قبول حقلي Expo ImagePicker `fileName` و`fileSize` كبديلين لاسم/حجم المرفق عند التطبيع، مع أولوية القيم الأساسية القائمة واختبارات الاسم وMIME والحجم وحدود التحقق. لا تعديل على مكونات الواجهة أو ملفات Android.
- **قفل التكامل:** حصري لمخرجات هذا التكليف المحدد على `main` عبر remote `github` وفق `docs/GITHUB_SYNC.md`، بعد نجاح الفحوص وعدم ظهور تعارض upstream.
- **الضوابط:** لا force-push أو reset أو بناء Android/APK/AAB أو توقيع أو تثبيت. أوقف الدفع وأعد فحص الحالة إذا تغيّر remote قبل المزامنة.
