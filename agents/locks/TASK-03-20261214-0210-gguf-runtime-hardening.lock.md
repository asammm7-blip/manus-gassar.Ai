# قفل متابعة GGUF

- **Task ID:** TASK-03-20261214-0210-gguf-runtime-hardening
- **الوكيل:** 03 — النماذج المحلية وGGUF
- **SHA البداية:** 86aef5fea2dd687cabe6cab8125aa0afce9bbca4
- **بدأ الحجز:** 2026-12-14 02:10 +03:00
- **ينتهي الحجز:** 2026-12-14 02:55 +03:00
- **النطاق:** مراجعة وتحسين إدارة ميزانية RAM/التخزين ودورة استيراد وتفعيل GGUF واختبارات المجال.
- **الملفات المحتملة:** lib/local-model-manager.ts، lib/local-runtime-config.ts، src/ml/gguf-runtime.native.ts، src/ml/gguf-runtime.ts، src/ml/model-safety.ts، tests/local-model-manager.test.ts، tests/local-server-http.test.ts، docs/implementation/03-gguf-runtime-task-2026-12-11.md.
- **التعارضات:** لا يوجد قفل نشط متعارض بعد تحديث github/main؛ أقفال الوكلاء الظاهرة ذات الحالة RELEASED ومجالات مختلفة.
