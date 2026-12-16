import { describe, expect, it, vi } from 'vitest';
import {
  createFontSettingsWriter,
  loadFontSettings,
  type FontSettingsStorage,
} from '../lib/font-settings-storage';

function createStorage() {
  const getItem = vi.fn(async (_key: string): Promise<string | null> => null);
  const setItem = vi.fn(async (_key: string, _value: string): Promise<void> => undefined);
  return { getItem, setItem } satisfies FontSettingsStorage;
}

describe('font settings storage', () => {
  it('keeps defaults for missing or invalid saved values', async () => {
    const storage = createStorage();
    storage.getItem.mockImplementation(async (key) => (key === 'gassar_font_scale' ? '' : 'comic'));

    await expect(loadFontSettings(storage)).resolves.toEqual({
      fontScale: 'medium',
      fontFamily: 'system',
    });
  });

  it('keeps defaults for rejected reads while preserving the other valid setting', async () => {
    const storage = createStorage();
    storage.getItem.mockImplementation(async (key) => {
      if (key === 'gassar_font_scale') throw new Error('storage unavailable');
      return 'serif';
    });

    await expect(loadFontSettings(storage)).resolves.toEqual({
      fontScale: 'medium',
      fontFamily: 'serif',
    });
  });

  it('uses saved valid values', async () => {
    const storage = createStorage();
    storage.getItem.mockImplementation(async (key) => (key === 'gassar_font_scale' ? 'large' : 'mono'));

    await expect(loadFontSettings(storage)).resolves.toEqual({
      fontScale: 'large',
      fontFamily: 'mono',
    });
  });

  it('serializes quick writes and commits each value only after it is stored', async () => {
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
    const committed: string[] = [];
    const writer = createFontSettingsWriter(storage, {
      scale: (value) => committed.push(value),
      family: (value) => committed.push(value),
    });

    const first = writer('scale', 'small');
    const second = writer('scale', 'large');
    await firstWriteStarted;

    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(committed).toEqual([]);

    finishFirstWrite();
    await Promise.all([first, second]);

    expect(storage.setItem.mock.calls).toEqual([
      ['gassar_font_scale', 'small'],
      ['gassar_font_scale', 'large'],
    ]);
    expect(committed).toEqual(['small', 'large']);
  });

  it('does not commit failed writes and lets a later write recover', async () => {
    const storage = createStorage();
    storage.setItem.mockRejectedValueOnce(new Error('disk full')).mockResolvedValueOnce(undefined);
    const commitScale = vi.fn();
    const writer = createFontSettingsWriter(storage, {
      scale: commitScale,
      family: vi.fn(),
    });

    await expect(writer('scale', 'small')).rejects.toThrow('disk full');
    expect(commitScale).not.toHaveBeenCalled();

    await expect(writer('scale', 'large')).resolves.toBeUndefined();
    expect(commitScale).toHaveBeenCalledTimes(1);
    expect(commitScale).toHaveBeenCalledWith('large');
  });
});
