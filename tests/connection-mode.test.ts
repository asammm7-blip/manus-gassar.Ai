import { describe, expect, it } from 'vitest';
import { canSendMessage, requiresLocalModel } from '../src/chat/connection-mode';

describe('Connection mode rules', () => {
  it('يسمح بالإرسال أونلاين دون نموذج محلي', () => {
    expect(requiresLocalModel('online')).toBe(false);
    expect(canSendMessage('online', false)).toBe(true);
  });

  it('يشترط نموذجاً نشطاً في وضع الأوفلاين', () => {
    expect(requiresLocalModel('offline')).toBe(true);
    expect(canSendMessage('offline', false)).toBe(false);
    expect(canSendMessage('offline', true)).toBe(true);
  });

  it('يسمح الوضع التلقائي بالإرسال دون إجبار المستخدم على نموذج محلي', () => {
    expect(requiresLocalModel('auto')).toBe(false);
    expect(canSendMessage('auto', false)).toBe(true);
  });
});
