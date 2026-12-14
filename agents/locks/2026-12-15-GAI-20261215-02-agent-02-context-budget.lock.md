# قفل Agent 02 — احتساب ميزانية الطلب الكامل

- **Lock ID:** `GAI-20261215-02-agent-02-context-budget`
- **Task ID:** `GAI-20261215-02`
- **الوكيل:** 02 — محرك المحادثة
- **الفرع الهدف:** `main`
- **SHA البداية:** `9c5fd82eb0d4ff27b01cc489b34df01ca07bc693`
- **وقت البدء:** `2026-12-15T01:05:00+03:00 Asia/Aden`
- **وقت الانتهاء الأقصى:** `2026-12-15T01:45:00+03:00 Asia/Aden`
- **الحالة:** `ACTIVE`
- **الملفات المحجوزة:**
  - `src/chat/context-budget.ts`
  - `src/chat/request-builder.ts`
  - `src/chat/chat-controller.ts`
  - `app/chat/[id].tsx`
  - `tests/context-budget.test.ts`
  - `tests/request-builder-attachments.test.ts`
  - `agents/reports/agent-02/2026-12-15_run.md`
- **النطاق:** احتساب system/history/target/attachments/features/inline في الطلب النهائي، رفض الإدخال الحالي أو inline عند تجاوز الحد، والإعلان المرئي عن الاختصار.
- **الضوابط:** لا اعتماديات جديدة، لا تغيير مزودات أو تخزين، لا بناء APK/AAB أو Gradle أو EAS، ولا force-push أو reset.
