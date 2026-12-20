# قفل الوكيل 02 — نطاق URL Context للرسالة الحالية

- **Lock ID:** `GAI-20261220-17-agent-02-url-context-scope`
- **Task ID:** `GAI-20261220-17`
- **الوكيل:** 02 — محرك المحادثة
- **الفرع:** `main`
- **SHA البداية:** `1b65d87f2444f9ab9e00fb7c269ebc162cfccb6a`
- **وقت البدء:** `2026-12-21T01:07:00+03:00 Asia/Aden`
- **وقت التحرير:** `2026-12-21T01:09:15+03:00 Asia/Aden`
- **الحالة:** `RELEASED`
- **الملفات المحجوزة:** `src/chat/request-builder.ts`، `tests/request-builder-attachments.test.ts`، `agents/queue/GAI-20261220-17-url-context-history-privacy-scope.md`، هذا القفل
- **النطاق المنجز:** قُصر تفعيل URL Context على رابط الرسالة الحالية المرفق صراحة، وأضيف اختبار يمنع تفعيله بسبب رابط تاريخي في متابعة غير مرتبطة.
- **الفحوص:** نجح الاختبار المركز و`pnpm verify`؛ 61 ملفاً و515 اختباراً ناجحاً؛ بقيت 3 تحذيرات lint غير مانعة، ولا تحقق Android.
- **القيود:** لا تغيير للمصادقة أو التخزين، لا بناء Android، لا APK/AAB، لا force-push أو reset.
