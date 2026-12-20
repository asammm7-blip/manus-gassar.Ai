import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const homeSource = () => readFile(resolve(process.cwd(), 'app/(tabs)/index.tsx'), 'utf8');

describe('إمكانية الوصول لقوائم المحادثة', () => {
  it('يسمي أفعال قائمة المحادثة وحقول الوسوم وإعادة التسمية', async () => {
    const source = await homeSource();
    const labels = [
      'إغلاق خيارات المحادثة',
      'إعادة تسمية المحادثة',
      'إدارة وسوم المحادثة',
      'نسخ المحادثة',
      'مشاركة المحادثة',
      'حذف المحادثة',
      'إغلاق نافذة وسوم المحادثة',
      'اسم المحادثة الجديد',
      'إلغاء إعادة تسمية المحادثة',
      'حفظ اسم المحادثة',
    ];

    for (const label of labels) expect(source).toContain(`accessibilityLabel="${label}"`);
    expect(source).toContain('accessibilityLabel={selectedConversation?.pinned ?');
    expect(source).toContain('accessibilityLabel="إضافة وسم للمحادثة"');
  });
});
