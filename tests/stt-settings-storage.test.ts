import { describe, expect, it, vi } from 'vitest';
import { createSttSettingsWriter, type SttSettingsStorage } from '../lib/stt-settings-storage';

function createStorage() {
  const setItem = vi.fn(async (_key: string, _value: string): Promise<void> => undefined);
  return { setItem } satisfies SttSettingsStorage;
}

describe('STT settings storage', () => {
  it.each([
    ['allowFallback', false, 'gassar_stt_allow_fallback', 'false'],
    ['allowFallback', true, 'gassar_stt_allow_fallback', 'true'],
    ['directSend', false, 'gassar_stt_direct_send', 'false'],
    ['directSend', true, 'gassar_stt_direct_send', 'true'],
  ] as const)('persists %s=%s to its established key', async (setting, value, key, storedValue) => {
    const storage = createStorage();
    const commit = vi.fn();
    const writer = createSttSettingsWriter(storage, {
      allowFallback: commit,
      directSend: commit,
    });

    await writer(setting, value);

    expect(storage.setItem).toHaveBeenCalledWith(key, storedValue);
    expect(commit).toHaveBeenCalledWith(value);
  });

  it('does not commit a rejected write and allows a later save to recover', async () => {
    const storage = createStorage();
    storage.setItem.mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce(undefined);
    const commit = vi.fn();
    const writer = createSttSettingsWriter(storage, {
      allowFallback: commit,
      directSend: vi.fn(),
    });

    await expect(writer('allowFallback', false)).rejects.toThrow('disk full');
    expect(commit).not.toHaveBeenCalled();

    await expect(writer('allowFallback', true)).resolves.toBeUndefined();
    expect(commit).toHaveBeenCalledTimes(1);
    expect(commit).toHaveBeenCalledWith(true);
  });

  it('serializes rapid writes to each preference and commits only after each save', async () => {
    const storage = createStorage();
    let finishFirstWrite!: () => void;
    let markFirstWriteStarted!: () => void;
    const firstWrite = new Promise<void>((resolve) => { finishFirstWrite = resolve; });
    const firstWriteStarted = new Promise<void>((resolve) => { markFirstWriteStarted = resolve; });
    storage.setItem
      .mockImplementationOnce(() => {
        markFirstWriteStarted();
        return firstWrite;
      })
      .mockResolvedValueOnce(undefined);
    const committed: boolean[] = [];
    const writer = createSttSettingsWriter(storage, {
      allowFallback: (value) => committed.push(value),
      directSend: vi.fn(),
    });

    const first = writer('allowFallback', false);
    const second = writer('allowFallback', true);
    await firstWriteStarted;

    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(committed).toEqual([]);

    finishFirstWrite();
    await Promise.all([first, second]);

    expect(storage.setItem.mock.calls).toEqual([
      ['gassar_stt_allow_fallback', 'false'],
      ['gassar_stt_allow_fallback', 'true'],
    ]);
    expect(committed).toEqual([false, true]);
  });
});
