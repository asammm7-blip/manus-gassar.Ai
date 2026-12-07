import { describe, expect, it, vi } from 'vitest';

const storage = new Map<string, string>();
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: async (key: string) => storage.get(key) ?? null,
    setItem: async (key: string, value: string) => { storage.set(key, value); },
    removeItem: async (key: string) => { storage.delete(key); },
  },
}));

import { BUILT_IN_PERSONAS, deletePersona, loadPersonas, savePersona, setSelectedPersonaId } from '@/lib/person-prompts';

describe('Arabic persona catalog', () => {
  it('ships useful Arabic-first built-in system prompts', () => {
    expect(BUILT_IN_PERSONAS.length).toBeGreaterThanOrEqual(5);
    expect(BUILT_IN_PERSONAS.every(persona => persona.prompt.length > 20)).toBe(true);
    expect(BUILT_IN_PERSONAS.find(persona => persona.id === 'arabic-writer')?.prompt).toContain('العربية');
  });

  it('persists custom personas and rejects deleting built-ins', async () => {
    const custom = await savePersona({ name: 'باحث عربي', description: 'اختبار', prompt: 'حلل النص العربي بدقة.' });
    expect((await loadPersonas()).some(persona => persona.id === custom.id)).toBe(true);
    await expect(deletePersona('arabic-writer')).rejects.toThrow('مدمجة');
    await setSelectedPersonaId(custom.id);
    await deletePersona(custom.id);
    expect((await loadPersonas()).some(persona => persona.id === custom.id)).toBe(false);
  });
});
