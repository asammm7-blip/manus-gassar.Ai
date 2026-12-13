# الخريطة المعمارية الحية — Gassar.AI

**المستودع:** `https://github.com/asammm7-blip/manus-gassar.Ai.git`
**خط أساس الكود:** `main` عند `5cb3c57e318fac734952f2bf50dd4ffc21747587` بتاريخ 2026-12-14. لم تتغير ملفات التطبيق بين `e90bc24509f2befd257a4364c68b48cce10ed933` وهذا الخط.
**التحقق:** نجح `pnpm verify` عند SHA خط الأساس: 297 اختباراً في 42 ملفاً و40 اختبار مزامنة، مع TypeScript وlint وبناء الخادم وفحص diff. لا يشمل ذلك Android أو MySQL.

## 1. التقنية والشكل التنفيذي

المشروع تطبيق Android أصلي مبني على Expo Router وReact Native، وليس تطبيق ويب. يثبت `package.json` Expo `~57.0.24` وReact Native `0.86.3` وReact `19.2.3` وTypeScript `~5.9.3` و`llama.rn` `0.13.0-rc.6` ومدير الحزم pnpm `9.12.0`. يتكون النظام من واجهة الهاتف، طبقة منطق ومخازن محلية في TypeScript، محولات native في Kotlin، وخادم Node/Express مع tRPC/REST وقاعدة MySQL اختيارية.

## 2. تدفق الدردشة والنماذج

```mermaid
flowchart TD
  UI[Expo Router: المنزل والمحادثة] --> CX[lib/chat-context.tsx]
  CX --> CTRL[src/chat/chat-controller.ts]
  CTRL --> REPO[src/chat/chat-repository.ts]
  CTRL --> RB[src/chat/request-builder.ts]
  RB --> BUDGET[src/chat/context-budget.ts]
  RB --> ATT[lib/attachment-service.ts]
  RB --> ROUTE{ConnectionMode / النموذج}
  ROUTE --> CLOUD[lib/cloud-model-service.ts]
  CLOUD --> PROVIDERS[واجهات مزودي النماذج]
  ROUTE --> LOCAL[lib/local-model-manager.ts]
  LOCAL --> RT[src/ml/gguf-runtime.ts]
  RT --> NATIVE[src/ml/gguf-runtime.native.ts]
  NATIVE --> LLAMA[llama.rn / llama.cpp]
```

`ChatController` هو مالك دورة الإرسال والإلغاء والنتيجة والحفظ؛ الشاشة تعرض الحالة ولا ينبغي أن تصبح مالكة لسياسة التوجيه أو الحفظ. `request-builder` ينسق وضع الاتصال، سجل الرسائل، المرفقات والميزانية قبل تسليم الطلب إلى مسار سحابي أو محلي. `chat-repository` يعزل حفظ واستعادة محادثات التطبيق. `local-model-manager` يدير استيراد GGUF والتفعيل والتوليد والإيقاف والحذف، بينما عقد `gguf-runtime` يفصل TypeScript عن التنفيذ الأصلي. أي تغيير في شكل الرسالة أو وضع الاتصال أو عملية التوليد يتطلب مراجعة عقود controller/builder/repository معاً.

مسار عرض رد المساعد مستقل عن منطق التوليد: `app/chat/[id].tsx` يمرر النص والإعدادات المرئية إلى `components/markdown-message.tsx`، الذي يفصل حالياً أسوار الشيفرة الثلاثية عن النص المحيط ويعرضها كبطاقات قابلة للنسخ. اتجاه النص العادي RTL واتجاه الشيفرة LTR. أي تحسين لتنسيق هذه البطاقات أو التمرير واختباراتها يملكه الوكيل 10؛ لا يستلزم تغيير `ChatController` أو مخزن المحادثة ما لم يظهر دليل منفصل.

## 3. تدفق المرفقات

```mermaid
flowchart LR
  PICK[منتقي الصور والملفات] --> SERVICE[lib/attachment-service.ts]
  SERVICE --> VALID[التحقق من URI وMIME والحجم والهوية]
  VALID --> EXTRACT[lib/document-extractor.ts]
  EXTRACT --> SNAP[لقطة المرفق في بيانات الرسالة]
  SNAP --> BUILDER[src/chat/request-builder.ts]
  BUILDER --> CONTEXT[نص ضمن ميزانية السياق]
  BUILDER --> INLINE[محتوى inline عند دعم المسار]
  CONTEXT --> MODEL[محلي أو سحابي]
  INLINE --> MODEL
```

مسؤولية قبول الملف وتطبيعه واستخراج المحتوى تقع في `attachment-service` و`document-extractor`؛ أما صلاحية إرسال نوع بعينه فتعود إلى عقد النموذج/المزود في `request-builder` وخدمة المزود. حفظ لقطة المرفق لا يثبت بقاء URI المؤقت بعد إعادة تشغيل النظام، وحذف رسالة يجب ألا يحذف ملف المستخدم الأصلي. يجب أن تتفق حدود الرفع والاستخراج والمحتوى inline، وأن تُختبر على Android الحقيقي قبل اعتبار دورة الملف مكتملة.

## 4. الصوت والخدمات الأصلية

`app/voice/index.tsx` ينسق واجهة جلسة الصوت، و`expo-speech-recognition` للتعرف، و`lib/speech-engine-service.ts` لفحص المحركات، و`src/audio/*` لقدرات الوضع ومحرك المحادثة الصوتية الحية، و`lib/tts-service.ts` للنطق. حزمة `gassar-device-telemetry` تربط JavaScript بوحدة Android (`GassarDeviceTelemetryModule.kt`) وخدمات foreground، ومنها `GassarVoiceService.kt` و`GassarServerService.kt`. الربط بخدمة foreground لا يعني أن Kotlin ينفذ STT أو VAD أو Wake Word أو AEC/AGC؛ هذه القدرات لا تُنسب إلى النظام دون تطبيق واختبار صريح.

الخادم المحلي يمر من `app/local-server.tsx` إلى `lib/local-model-server.ts` و`lib/local-server-protocol.ts` ثم إلى مدير النموذج والجسر الأصلي. تتعامل خدمة Android مع الإشعار ودورة foreground وWakeLock/Overlay؛ نجاح اختبارات TypeScript لا يثبت سلامة الأذونات أو دورة الخدمة على جهاز.

## 5. الخلفية والبيانات

```mermaid
flowchart LR
  APP[عميل التطبيق] --> API[server/_core: OAuth / REST / tRPC]
  API --> SDK[server/_core/sdk.ts]
  SDK --> DB[server/db.ts]
  DB --> SCHEMA[drizzle/schema.ts]
  SCHEMA --> MIG[drizzle migrations]
  APP --> LOCAL[مخازن محلية للمحادثات والتفضيلات]
```

المخازن المحلية للمحادثات والتفضيلات منفصلة عن هوية وخدمات الخلفية. تحدد `drizzle/schema.ts` الجداول وتحتوي `drizzle/0001_auth_sessions.sql` ترحيل جدول الجلسات الدائمة. ملف الحالة المنشور يقول إن الترحيل مولد وغير مطبق لغياب `DATABASE_URL`، وإن اختبار MySQL التكاملي غير متاح؛ لذلك لا تُعلن مصادقة الجلسة مكتملة إنتاجياً بناء على اختبارات mocked فقط. لا تُجرّب الترحيل على قاعدة إنتاجية ضمن دورة مجدولة.

## 6. الملكية والتداخلات الواجب حمايتها

| العقد/المسارات | مجال الملكية | نقاط التداخل التي تحتاج مالكاً واحداً |
|---|---|---|
| `lib/chat-context.tsx`, `src/chat/chat-controller.ts`, `src/chat/chat-repository.ts` | حالة المحادثة وحفظها | واجهات الدردشة، حذف/استعادة المحادثة، ملكية الطلب والإلغاء |
| `src/chat/request-builder.ts`, `src/chat/context-budget.ts` | تركيب الطلب والسياق | مزودو النماذج، المرفقات، الصور، بيانات النماذج المحلية |
| `lib/attachment-service.ts`, `lib/document-extractor.ts` | مرفقات ومحتوى المستند | الهوية والحجم وURI المؤقت ولقطة رسالة الدردشة |
| `lib/local-model-manager.ts`, `lib/local-model-server.ts`, `src/ml/*` | GGUF والخادم المحلي | الإلغاء، الحجز، projector، الذاكرة، native runtime |
| `app/voice/index.tsx`, `lib/tts-service.ts`, `src/audio/*`, `packages/gassar-device-telemetry/**` | الصوت وAndroid native | ملكية جلسة الصوت والأذونات وخدمات foreground |
| `server/_core/*`, `server/db.ts`, `drizzle/**` | OAuth والجلسات وقاعدة البيانات | JWT وmigration وعقد مزود OAuth والبيانات السحابية |
| `app.config.*`, `eas.json`, `package.json`, `packages/**/android/**` | تكوين Android والإصدارات | ABI والصلاحيات والاعتماديات وبناء native |

قبل تغيير أي عقد، افحص `agents/locks/` و`agents/registry/FILE_OWNERSHIP_AR.md`، وحدد اختباراً قريباً من حد الوحدة. لا تُمنح ملفات مثل `chat-context.tsx` أو `request-builder.ts` أو `local-model-manager.ts` أو `server/_core/*` لمهمتين متزامنتين.

## 7. حدود الإثبات

نجح `pnpm verify` في هذه الدورة على خط المصدر: TypeScript، 297 اختبار Vitest في 42 ملفاً، 40 اختبار مزامنة، lint، بناء الخادم و`git diff --check`. كما اجتازت لقطة التزام القفل فحوص المزامنة المصدرية. لا يوجد في هذه الدورة `eas build` أو Gradle assemble أو APK/AAB أو تثبيت/اختبار جهاز أو اختبار MySQL حي؛ تبقى هذه البوابات مفتوحة وفق `docs/RELEASE_GATES.md`.
