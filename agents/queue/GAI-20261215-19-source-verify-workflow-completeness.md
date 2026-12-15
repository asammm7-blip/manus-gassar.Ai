# GAI-20261215-19 — استكمال بوابة GitHub Actions للتحقق المصدرّي

- **الأولوية:** P2 — اتساق CI مع بوابة `pnpm verify` المعتمدة.
- **الحالة:** `IMPLEMENTED_SOURCE_TESTED`
- **المالك:** الوكيل 15 — التكامل ومراجعة المصدر وGitHub.
- **الملف:** `.github/workflows/source-validation.yml`.

## الدليل
يحتوي `package.json` على `verify` الذي يشغّل TypeScript وVitest واختبارات المزامنة وlint وبناء الخادم و`git diff --check`. لكن workflow الحالي يشغّل أول أربع مراحل فقط، ثم `git diff --exit-code`؛ لذلك لا يتحقق من بناء حزمة الخادم ولا من whitespace errors.

## النطاق
استبدال خطوات المصدر المنفصلة بخطوة `pnpm verify` واحدة، مع إبقاء خطوة مستقلة `git diff --exit-code` للتأكد من أن الاختبارات لم تغيّر الملفات المتتبعة. لا تغيير لبوابة Android/EAS.

## القبول
- يظهر في CI نجاح `pnpm verify` بكافة مراحله.
- تبقى خطوة عدم تعديل الملفات ناجحة.
- لا يتغير lockfile أو الاعتماديات أو متغيرات الأسرار.
- لا APK/AAB أو Gradle أو EAS أو اختبار جهاز.


## نتيجة التحقق
- GitHub Actions run: `49438413994` — `success`.
- الالتزام: `3c26633bd4d08c037ef174e32bdccc2d0a8f67c7`.
- `pnpm verify` اكتمل بنجاح: TypeScript، 343/343 Vitest، 40 اختبار مزامنة، lint، بناء الخادم، و`git diff --check`.
- حارس `git diff --exit-code` نجح بعد التحقق.
- لا بناء Android أو APK/AAB أو EAS ضمن المهمة.
