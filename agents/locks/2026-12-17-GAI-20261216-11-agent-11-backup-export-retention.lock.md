# قفل تنفيذ الوكيل 11 — تنظيف ملف النسخة بعد المشاركة

- **Lock ID:** `2026-12-17-GAI-20261216-11-agent-11-backup-export-retention`
- **Task ID:** `GAI-20261216-11`
- **الوكيل:** 11 — الإعدادات
- **الفرع:** `main`
- **SHA البداية:** `2042d407c5c922f69d94b2caec3b68df9d522ce6`
- **وقت بدء الدورة:** `2026-12-17T10:09:34+03:00 Asia/Aden`
- **وقت انتهاء الحجز الأقصى:** `2026-12-17T10:55:00+03:00 Asia/Aden`
- **الحالة:** `ACTIVE`
- **الملفات المحجوزة:** `app/settings/index.tsx`, `lib/temporary-backup-share.ts`, `tests/temporary-backup-share.test.ts`, `agents/queue/GAI-20261216-11-backup-export-retention.md`, `agents/handoffs/2026-12-17-GAI-20261216-11-agent-11-to-agent-12-backup-retention-review.md`, `agents/reports/agent-11/2026-12-17_run.md`, هذا القفل، وقفل التكامل.
- **النطاق:** نقل ملف JSON المؤقت إلى cache عند توفره، تنظيفه بعد نجاح المشاركة أو فشلها، والتحقق من عقد `expo-sharing` المثبت وإضافة اختبارات مصدرية. لا تغيير لصيغة النسخة أو بيانات المستخدم أو مفاتيح الاعتماد.
- **التنسيق:** طلب مراجعة الخصوصية من الوكيل 12 عبر handoff مستقل.
- **القيود:** لا Gradle أو EAS أو APK/AAB أو توقيع أو تثبيت أو نشر إصدار. يبقى اختبار المشاركة على Android يدوياً.
