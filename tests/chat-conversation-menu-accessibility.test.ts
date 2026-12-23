import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const chatSource = () => readFile(resolve(process.cwd(), 'app/chat/[id].tsx'), 'utf8');

describe('إمكانية الوصول لقائمة أفعال المحادثة الداخلية', () => {
  it('يمنح كل فعل قائمة المحادثة دور زر وتسمية واضحة', async () => {
    const source = await chatSource();
    const labels = [
      'مشاركة المحادثة بالكامل',
      'إعادة تسمية المحادثة',
      'تصدير المحادثة',
      'حذف المحادثة',
    ];

    for (const label of labels) {
      expect(source).toContain(`accessibilityLabel="${label}"`);
    }

    expect(source).toContain("accessibilityLabel={state.currentConversation?.pinned ? 'إلغاء تثبيت المحادثة' : 'تثبيت المحادثة'}");
    expect(source).toContain("accessibilityLabel={state.currentConversation?.favorite ? 'إزالة المحادثة من المفضلة' : 'إضافة المحادثة إلى المفضلة'}");
    expect(source).toContain("accessibilityLabel={state.currentConversation?.archived ? 'إلغاء أرشفة المحادثة' : 'أرشفة المحادثة'}");
    expect(source).toContain('accessibilityLabel={`فتح الفروع المحفوظة، العدد ${state.currentConversation?.branches?.length ?? 0}`}');
  });
});
