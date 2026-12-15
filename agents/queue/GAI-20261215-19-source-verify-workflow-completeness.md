# GAI-20261215-19 — استكمال بوابة GitHub Actions للتحقق المصدرّي

- **الأولوية:** P2 — اتساق CI مع بوابة `pnpm verify` المعتمدة.
- **الحالة:** `IN_PROGRESS`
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
