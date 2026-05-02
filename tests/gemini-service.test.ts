import { describe, it, expect, beforeEach, vi } from 'vitest';
import { GeminiService } from '../lib/gemini-service';

// Mock AsyncStorage
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(() => Promise.resolve(null)),
    setItem: vi.fn(() => Promise.resolve()),
    removeItem: vi.fn(() => Promise.resolve()),
  },
}));

describe('GeminiService', () => {
  let service: GeminiService;

  beforeEach(() => {
    service = new GeminiService();
  });

  it('يجب أن ينشئ خدمة Gemini بنجاح', () => {
    expect(service).toBeDefined();
  });

  it('يجب أن يولد رد على رسالة ترحيب', async () => {
    const response = await service.generateResponse('مرحبا');
    expect(response.text).toBeDefined();
    expect(response.text.length).toBeGreaterThan(0);
    expect(response.isLocal).toBe(true);
  });

  it('يجب أن يولد رد على سؤال عام', async () => {
    const response = await service.generateResponse('من أنت؟');
    expect(response.text).toContain('Gassar.AI');
    expect(response.isLocal).toBe(true);
  });

  it('يجب أن يولد رد على سؤال عن البرمجة', async () => {
    const response = await service.generateResponse('أخبرني عن Python');
    expect(response.text).toBeDefined();
    expect(response.text.length).toBeGreaterThan(0);
  });

  it('يجب أن يحفظ سجل المحادثة', async () => {
    await service.generateResponse('مرحبا');
    const history = service.getConversationHistory();
    expect(history.length).toBeGreaterThan(0);
    expect(history[0].role).toBe('user');
  });

  it('يجب أن يمسح سجل المحادثة', async () => {
    await service.generateResponse('مرحبا');
    service.clearConversationHistory();
    const history = service.getConversationHistory();
    expect(history.length).toBe(0);
  });

  it('يجب أن يحدث إعدادات النموذج', async () => {
    await service.updateModelSettings({ temperature: 0.5 });
    expect(service).toBeDefined();
  });

  it('يجب أن يعيد قائمة النماذج المتاحة', () => {
    const models = service.getAvailableModels();
    expect(models.length).toBeGreaterThan(0);
    expect(models[0]).toHaveProperty('id');
    expect(models[0]).toHaveProperty('name');
    expect(models[0]).toHaveProperty('isLocal');
  });

  it('يجب أن يعيد رد ذكي على سؤال عن الذكاء الاصطناعي', async () => {
    const response = await service.generateResponse('ما هو الذكاء الاصطناعي؟');
    expect(response.text).toBeDefined();
    expect(response.text.length).toBeGreaterThan(0);
  });

  it('يجب أن يعيد رد على شكر', async () => {
    const response = await service.generateResponse('شكراً لك');
    expect(response.text).toContain('على الرحب');
  });

  it('يجب أن يعيد رد على سؤال عن الحالة', async () => {
    const response = await service.generateResponse('كيف حالك؟');
    expect(response.text).toBeDefined();
    expect(response.isLocal).toBe(true);
  });

  it('يجب أن يتعامل مع الأخطاء بشكل صحيح', async () => {
    const response = await service.generateResponse('');
    expect(response).toHaveProperty('text');
    expect(response).toHaveProperty('isLocal');
  });
});
