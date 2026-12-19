# تقييم تقني: OCR عربي محلي على Android

- **التاريخ:** 2026-12-20
- **المستودع/الفرع:** asammm7-blip/manus-gassar.Ai / main
- **الغرض:** إزالة العائق التقني أمام OCR عربي محلي للصور وملفات PDF الممسوحة، دون إضافة اعتماد أو نموذج قبل قياسه على Android.
- **الحالة:** دراسة مكتبية أولية مكتملة؛ إثبات المفهوم والاختيار الإنتاجي ما زالا غير منفذين.

## 1. خلاصة القرار

لا نعتمد Google ML Kit Text Recognition v2 كحل OCR عربي؛ وثائق Google تذكر دعماً لخطوط Latin وChinese وDevanagari وJapanese وKorean ولا تدرج الخط العربي ضمن OCR v2. وجود العربية في منتج آخر من ML Kit مثل التعرف على الكتابة اليدوية أو تحديد اللغة لا يعني أن OCR المطبوع يدعمها.

المرشح الأول لإثبات المفهوم هو **Tesseract 5 مع بيانات اللغة ara**؛ لأن المشروع مفتوح المصدر بترخيص Apache-2.0، ووثائقه تذكر إمكانية البناء لأهداف Android، كما توجد بيانات تدريب عربية منفصلة. هذا لا يثبت جودة كافية أو أداءً مقبولاً على أجهزة Gassar.AI. يجب تدقيق ترخيص ملف traineddata وتبعيات البناء مستقلاً عن ترخيص المحرك.

المرشح المقارن هو **PaddleOCR PP-OCRv5 Arabic mobile recognition**؛ وثائقه تسمي نموذجاً عربياً يدعم العربية والفارسية والأويغورية والأردية والبشتوية والكردية والسندية والبلوشية والإنجليزية. لكن توثيق اللغات وحده لا يثبت قابلية دمج خط inference في Expo/React Native أو حجم التطبيق أو الأداء على الجهاز المستهدف.

## 2. مقارنة الخيارات

| الخيار | دعم العربية المطبوع | الترخيص/التوزيع | ملاءمة Android | القرار |
|---|---|---|---|---|
| ML Kit Text Recognition v2 | العربية غير مدرجة ضمن خطوط OCR v2 المعلنة | خدمة/SDK Google؛ تفاصيل التوزيع ليست سبب الاستبعاد | تكامل Android معروف، لكن نقص دعم الخط العربي يحسم الاستبعاد | مرفوض كحل OCR عربي أساسي |
| Tesseract 5 + ara traineddata | توجد بيانات تدريب عربية منفصلة | المحرك Apache-2.0؛ ترخيص بيانات اللغة يجب التحقق منه منفصلاً | وثائق Tesseract تذكر البناء لأهداف Android؛ يلزم إثبات تكامل RN/Expo | المرشح الأول للـPoC |
| PaddleOCR PP-OCRv5 Arabic | نموذج عربي مذكور صراحة في جدول النماذج | يجب تدقيق تراخيص runtime والأوزان وكل التبعيات | يلزم إثبات مسار تشغيل Android/ARM64 وحجم النموذج | مرشح مقارنة للـPoC |

## 3. نطاق إثبات المفهوم المطلوب

1. إنشاء مشروع/وحدة Android تجريبية منفصلة عن مسار الإنتاج، دون تغيير ملفات Gradle أو Manifest في التطبيق الرئيسي قبل مراجعة مالك التكامل الأصلي.
2. تجربة Tesseract 5 مع بيانات ara، وتجربة PaddleOCR العربي عند توفر مسار تشغيل Android موثق.
3. استخدام مجموعة اختبار محلية لا تحتوي بيانات شخصية: نص عربي مطبوع واضح، نص عربي/إنجليزي مختلط، أرقام وعلامات ترقيم، صور منخفضة الجودة، صور بلا نص، وصفحات PDF ممسوحة.
4. قياس حجم ملفات runtime وبيانات اللغة، حجم APK التجريبي، زمن المعالجة، أعلى RAM، ودقة النص على عينة معلّمة يدوياً.
5. قياس أثر دقة الصورة واتجاه الصفحة، وRTL، وتسلسل الصفحات. لا يُفترض أن OCR يحافظ على تخطيط الصفحة أو ترتيب الأعمدة.
6. اختبار إلغاء العملية أثناء المعالجة، انتهاء المهلة، نفاد الذاكرة، صفحة تالفة، ملف كبير، والتنظيف الآمن للملفات المؤقتة.
7. اختبار PDF المختلط: استخراج النص من الطبقة النصية أولاً، وعدم إعادة OCR للنص نفسه، ثم OCR للصفحات التي لا تحتوي طبقة نصية فقط.

## 4. شروط القبول قبل الدمج في التطبيق

- اختيار محرك واحد بناءً على نتائج القياس، لا على توفر مكتبة JavaScript فقط.
- توافق موثق مع Android ARM64 وإصدار Android الأدنى للمشروع.
- ترخيص موثق للمحرك وبيانات اللغة والأوزان والتبعيات.
- حد معلن لعدد صفحات PDF ودقة الصورة والوقت والذاكرة والحجم الكلي.
- إلغاء حقيقي يوقف العمل الأصلي ويحرر الموارد، مع عدم حذف الملف الأصلي.
- بقاء OCR محلياً في وضع offline؛ لا رفع تلقائي ولا OCR سحابي دون اختيار صريح من المستخدم.
- اختبارات مصدرية ثم اختبار APK تجريبي مصرح به على جهاز Android فعلي قبل إعلان الميزة جاهزة.

## 5. ما لم يُنفذ وما لا يجوز ادعاؤه

- لم تُضف مكتبة OCR أو بيانات لغة أو نموذج إلى التطبيق.
- لم تُجرَ مقارنة أداء أو دقة على هاتف Android.
- لم يُبنَ APK/AAB أو EAS build.
- لا يوجد حالياً OCR عربي محلي جاهز في Gassar.AI؛ تمرير PDF الممسوح إلى نموذج سحابي يدعم الرؤية مسار مختلف ولا يُعد OCR محلياً.

## 6. المصادر الرسمية

- Google ML Kit Text Recognition v2: https://developers.google.com/ml-kit/vision/text-recognition/v2
- Google ML Kit Text Recognition v2 supported languages: https://developers.google.com/ml-kit/vision/text-recognition/v2/languages
- Tesseract installation and Arabic traineddata package references: https://tesseract-ocr.github.io/tessdoc/Installation.html
- Tesseract 5 user manual and Android compilation note: https://tesseract-ocr.github.io/tessdoc/
- Tesseract repository and Apache-2.0 engine license: https://github.com/tesseract-ocr/tesseract
- PaddleOCR PP-OCRv5 model/language matrix: https://github.com/PaddlePaddle/PaddleOCR/blob/main/docs/version3.x/algorithm/PP-OCRv5/PP-OCRv5_multi_languages.en.md
- PaddleOCR OCR pipeline language list: https://www.paddleocr.ai/latest/en/version3.x/pipeline_usage/OCR.html
