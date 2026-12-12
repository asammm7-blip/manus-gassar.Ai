import { describe, expect, it, vi } from 'vitest';
import { openAndroidSettingsWithFallback } from '../src/audio/android-settings-navigation';

describe('Android speech settings navigation', () => {
  it('stops at the first available settings activity', async () => {
    const start = vi.fn(async (action: string) => {
      if (action === 'android.settings.VOICE_INPUT_SETTINGS') throw new Error('not available');
    });
    const fallback = vi.fn(async () => undefined);
    await openAndroidSettingsWithFallback(
      ['android.settings.VOICE_INPUT_SETTINGS', 'android.settings.INPUT_METHOD_SETTINGS'], start, fallback,
    );
    expect(start.mock.calls.map(([action]) => action)).toEqual([
      'android.settings.VOICE_INPUT_SETTINGS', 'android.settings.INPUT_METHOD_SETTINGS',
    ]);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('opens app settings only after every safe settings activity fails', async () => {
    const start = vi.fn(async () => { throw new Error('activity missing'); });
    const fallback = vi.fn(async () => undefined);
    await openAndroidSettingsWithFallback(['voice', 'input-method'], start, fallback);
    expect(start).toHaveBeenCalledTimes(2);
    expect(fallback).toHaveBeenCalledOnce();
  });
});
