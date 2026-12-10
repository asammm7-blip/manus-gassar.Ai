import { afterEach, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => ({
  files: new Map<string, number>(),
  removed: [] as string[],
}));

vi.mock('expo-file-system/legacy', () => ({
  documentDirectory: 'file:///documents/',
  cacheDirectory: 'file:///cache/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  getInfoAsync: async (uri: string) => ({ exists: storage.files.has(uri), isDirectory: false, size: storage.files.get(uri) ?? 0 }),
  getFreeDiskStorageAsync: async () => 100 * 1024 * 1024 * 1024,
  makeDirectoryAsync: async () => undefined,
  copyAsync: async ({ from, to }: { from: string; to: string }) => { storage.files.set(to, storage.files.get(from) ?? 0); },
  deleteAsync: async (uri: string) => { storage.removed.push(uri); storage.files.delete(uri); },
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => undefined } }));
vi.mock('@/src/ml/gguf-runtime', () => ({ initGgufModel: vi.fn(), loadGgufModelInfo: vi.fn() }));

import { LocalModelManager } from '../lib/local-model-manager';
import { MAX_SAFE_MODEL_BYTES } from '../src/ml/model-safety';

afterEach(() => { storage.files.clear(); storage.removed.length = 0; });

describe('projector import safety', () => {
  async function makeManager() {
    storage.files.set('file:///picked/model.gguf', 4096);
    const manager = new LocalModelManager();
    await manager.selectModel('file:///picked/model.gguf', 'language-model.gguf');
    return { manager, model: manager.getAvailableModels()[0] };
  }

  it('rejects oversized projector metadata before copying', async () => {
    const { manager, model } = await makeManager();
    storage.files.set('file:///picked/mmproj-large.gguf', MAX_SAFE_MODEL_BYTES + 1);
    await expect(manager.selectProjector(model.id, 'file:///picked/mmproj-large.gguf')).rejects.toThrow('16GB');
    expect(model.multimodalProjector).toBeUndefined();
    expect([...storage.files.keys()].filter(path => path.includes('mmproj-model'))).toHaveLength(0);
  });

  it('rejects non-GGUF projector files and removes the replaced owned copy', async () => {
    const { manager, model } = await makeManager();
    storage.files.set('file:///picked/mmproj-a.gguf', 1024);
    storage.files.set('file:///picked/mmproj-b.gguf', 2048);
    await expect(manager.selectProjector(model.id, 'file:///picked/mmproj-a.gguf', 'projector.bin')).rejects.toThrow('صيغة GGUF');
    await manager.selectProjector(model.id, 'file:///picked/mmproj-a.gguf');
    const previous = model.multimodalProjector!;
    await manager.selectProjector(model.id, 'file:///picked/mmproj-b.gguf');
    expect(storage.removed).toContain(previous);
    expect(storage.files.has(previous)).toBe(false);
    expect(model.multimodalProjector).not.toBe(previous);
  });
});
