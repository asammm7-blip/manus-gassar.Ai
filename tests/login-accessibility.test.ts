import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const loginSource = () => readFile(resolve(process.cwd(), 'app/auth/login.tsx'), 'utf8');

describe('إمكانية الوصول لشاشة الدخول', () => {
  it('يسمي حقول الدخول وأفعال المصادقة والحالة الحساسة لكلمة المرور', async () => {
    const source = await loginSource();
    for (const label of ['الاسم', 'البريد الإلكتروني', 'كلمة المرور', 'الدخول كضيف']) {
      expect(source).toContain(`accessibilityLabel="${label}"`);
    }

    expect(source).toContain("accessibilityLabel={showPassword ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}");
    expect(source).toContain("accessibilityLabel={isSignUp ? 'إنشاء حساب' : 'تسجيل الدخول'}");
    expect(source).toContain("accessibilityLabel={isSignUp ? 'الانتقال إلى تسجيل الدخول' : 'الانتقال إلى إنشاء حساب'}");
    expect(source).toContain('accessibilityState={{ disabled: isLoading, busy: isLoading }}');
  });
});
