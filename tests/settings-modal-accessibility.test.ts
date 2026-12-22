import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const settingsSource = () => readFile(resolve(process.cwd(), 'app/settings/index.tsx'), 'utf8');

const getModal = (source: string, visibleState: string, nextVisibleState: string) => {
  const start = source.indexOf(`<Modal visible={${visibleState}`);
  const end = source.indexOf(`<Modal visible={${nextVisibleState}`, start + 1);
  expect(start).toBeGreaterThanOrEqual(0);
  expect(end).toBeGreaterThan(start);
  return source.slice(start, end);
};

const expectEveryButtonToHaveArabicAccessibility = (jsx: string, extraLabeledInputs = 0) => {
  const buttons = jsx.match(/<TouchableOpacity\b/g)?.length ?? 0;
  expect(buttons).toBeGreaterThan(0);
  expect(jsx.match(/\baccessibilityRole="button"/g)?.length ?? 0).toBe(buttons);
  expect(jsx.match(/\baccessibilityLabel=/g)?.length ?? 0).toBe(buttons + extraLabeledInputs);
};

describe('إمكانية الوصول لنوافذ الإعدادات', () => {
  it('يسمي كل خيارات اللغة والإغلاق ويعلن اللغة المختارة', async () => {
    const source = await settingsSource();
    const modal = getModal(source, 'showLanguageMenu', 'showPersonas');

    expectEveryButtonToHaveArabicAccessibility(modal);
    expect(modal).toContain("accessibilityLabel={`اختيار لغة التطبيق: ${lang === 'ar' ? 'العربية' : 'الإنجليزية'}`}");
    expect(modal).toContain('accessibilityState={{ selected: appLanguage === lang }}');
    expect(modal).toContain('إغلاق نافذة لغة التطبيق');
  });

  it('يسمي اختيار الشخصيات وحذفها وحقولها وأفعال الحفظ والإغلاق', async () => {
    const source = await settingsSource();
    const modal = getModal(source, 'showPersonas', 'showBackupSettings');

    expectEveryButtonToHaveArabicAccessibility(modal, 2);
    expect(modal).toContain('accessibilityLabel={`اختيار شخصية المساعد: ${persona.name}`}');
    expect(modal).toContain('accessibilityState={{ selected: selectedPersonaId === persona.id }}');
    expect(modal).toContain('accessibilityLabel={`حذف شخصية المساعد: ${persona.name}`}');
    expect(modal).toContain('accessibilityLabel="اسم الشخصية المخصصة"');
    expect(modal).toContain('accessibilityLabel="تعليمات الشخصية المخصصة"');
    expect(modal).toContain('حفظ الشخصية المخصصة واستخدامها');
    expect(modal).toContain('تحديث الشخصية المخصصة وحفظها');
    expect(modal).toContain('إغلاق نافذة شخصية المساعد');
    expect(modal.match(/<TextInput\b/g)?.length ?? 0).toBe(2);
    expect(modal.match(/\baccessibilityLabel=/g)?.length ?? 0).toBe(
      (modal.match(/<TouchableOpacity\b/g)?.length ?? 0) + 2,
    );
  });

  it('يسمي خيارات حجم الخط ونوعه ويعلن الخيارات المحددة والإغلاق', async () => {
    const source = await settingsSource();
    const sizeModal = getModal(source, 'showFontSettings', 'showFontFamilySettings');
    const familyModal = source.slice(source.indexOf('<Modal visible={showFontFamilySettings}'));

    expectEveryButtonToHaveArabicAccessibility(sizeModal);
    expect(sizeModal).toContain("accessibilityLabel={`اختيار حجم الخط: ${scale === 'small' ? 'صغير' : scale === 'large' ? 'كبير' : 'متوسط'}`}");
    expect(sizeModal).toContain('accessibilityState={{ selected: fontScale === scale }}');
    expect(sizeModal).toContain('إغلاق نافذة حجم الخط');

    expectEveryButtonToHaveArabicAccessibility(familyModal);
    expect(familyModal).toContain("accessibilityLabel={`اختيار نوع الخط: ${family === 'system' ? 'النظام' : family === 'sans' ? 'Sans' : family === 'serif' ? 'Serif' : 'Mono'}`}");
    expect(familyModal).toContain('accessibilityState={{ selected: fontFamily === family }}');
    expect(familyModal).toContain('إغلاق نافذة نوع الخط');
  });

  it('يسمي تحرير اسم المستخدم وحقل الإدخال وحفظ الاسم', async () => {
    const source = await settingsSource();
    const profile = source.slice(source.indexOf('{/* Profile Section */}'), source.indexOf('{/* AI Model Section */}'));

    expectEveryButtonToHaveArabicAccessibility(profile, 1);
    expect(profile).toContain('accessibilityLabel="اسم المستخدم"');
    expect(profile).toContain('accessibilityLabel={`تعديل اسم المستخدم: ${profileName}`}');
    expect(profile).toContain('accessibilityLabel="حفظ اسم المستخدم"');
    expect(profile.match(/<TextInput\b/g)?.length ?? 0).toBe(1);
    expect(profile.match(/\baccessibilityLabel=/g)?.length ?? 0).toBe(
      (profile.match(/<TouchableOpacity\b/g)?.length ?? 0) + 1,
    );
  });
});
