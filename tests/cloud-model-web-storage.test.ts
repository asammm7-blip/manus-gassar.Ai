import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('expo-secure-store', () => ({
  getItemAsync: vi.fn(),
  setItemAsync: vi.fn(),
  deleteItemAsync: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'web' } }));

import * as SecureStore from 'expo-secure-store';
import { CloudModelService } from '../lib/cloud-model-service';

type StorageMock = Storage & { values: Map<string, string> };

function createStorage(): StorageMock {
  const values = new Map<string, string>();
  return {
    values,
    length: 0,
    clear: vi.fn(() => values.clear()),
    getItem: vi.fn((key: string) => values.get(key) ?? null),
    key: vi.fn((index: number) => [...values.keys()][index] ?? null),
    removeItem: vi.fn((key: string) => values.delete(key)),
    setItem: vi.fn((key: string, value: string) => values.set(key, value)),
  } as unknown as StorageMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe('CloudModelService web key storage', () => {
  it('stores keys in sessionStorage and never SecureStore or localStorage', async () => {
    const session = createStorage();
    const local = createStorage();
    vi.stubGlobal('sessionStorage', session);
    vi.stubGlobal('localStorage', local);

    const service = new CloudModelService();
    await service.saveApiKey('gemini', '  session-key  ');

    expect(session.getItem('gassar_cloud_api_key_gemini')).toBe('session-key');
    expect(local.setItem).not.toHaveBeenCalled();
    expect(SecureStore.setItemAsync).not.toHaveBeenCalled();
    await expect(service.hasApiKey('gemini')).resolves.toBe(true);

    await service.removeApiKey('gemini');
    expect(session.getItem('gassar_cloud_api_key_gemini')).toBeNull();
  });

  it('does not fail when browser storage is unavailable and keeps the key only in memory', async () => {
    const disabledStorage = {
      getItem: vi.fn(() => { throw new Error('storage disabled'); }),
      setItem: vi.fn(() => { throw new Error('storage disabled'); }),
      removeItem: vi.fn(() => { throw new Error('storage disabled'); }),
    } as unknown as Storage;
    vi.stubGlobal('sessionStorage', disabledStorage);

    const service = new CloudModelService();
    await service.saveApiKey('openai', 'temporary-key');
    await expect(service.hasApiKey('openai')).resolves.toBe(true);
    await service.removeApiKey('openai');
    await expect(service.hasApiKey('openai')).resolves.toBe(false);
  });
});
