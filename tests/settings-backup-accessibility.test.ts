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

  it('يوجه تصدير ZIP إلى خدمة التنظيف ويعرض فشلها بدلاً من نجاح التصدير', async () => {
    const source = await settingsSource();
    const portableHandler = source.slice(
      source.indexOf('const handleExportPortableBackup'),
      source.indexOf('const handleExportLegacyBackup'),
    );

    expect(source).toContain('shareTemporaryBackupArchive(encodeBase64Bytes(archive))');
    expect(portableHandler).toContain('await sharePortableArchive(await exportPortableBackup()); Alert.alert(\'تم التصدير\'');
    expect(portableHandler).toContain('catch (error) { showBackupExportError(error, \'تعذر إنشاء النسخة المحمولة.\'); }');
    expect(portableHandler.indexOf('await sharePortableArchive')).toBeLessThan(portableHandler.indexOf('Alert.alert(\'تم التصدير\''));
  });
});
