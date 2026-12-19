import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const settingsSource = () => readFile(resolve(process.cwd(), 'app/settings/index.tsx'), 'utf8');

describe('إمكانية الوصول لنافذة النسخ الاحتياطي في الإعدادات', () => {
  it('يسمي حقل كلمة المرور وأفعال النسخ والاستيراد والإغلاق بالعربية', async () => {
    const source = await settingsSource();

    expect(source).toContain('accessibilityLabel="كلمة مرور النسخة الاحتياطية المشفرة"');
    expect(source).toContain('accessibilityRole="button" accessibilityLabel="تصدير نسخة احتياطية محمولة مشفرة ومشاركتها"');
    expect(source).toContain('accessibilityRole="button" accessibilityLabel="تصدير نسخة احتياطية محمولة غير مشفرة مع المرفقات"');
    expect(source).toContain('accessibilityRole="button" accessibilityLabel="استيراد نسخة احتياطية بصيغة JSON أو ZIP ودمجها"');
    expect(source).toContain('accessibilityRole="button" accessibilityLabel="تصدير نسخة JSON غير مشفرة للتوافق"');
    expect(source).toContain('accessibilityRole="button" accessibilityLabel="إغلاق إعدادات النسخ الاحتياطي"');
  });
});
