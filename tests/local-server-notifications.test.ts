import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  store: new Map<string, string>(), granted: false, importance: 4, request: vi.fn(), open: vi.fn(),
}));
vi.mock('react-native', () => ({ Platform: { OS: 'android' }, Linking: { openSettings: mocks.open }, AppState: { addEventListener: () => ({ remove() {} }) } }));
vi.mock('expo-application', () => ({ applicationId: 'com.gassar.test' }));
vi.mock('expo-intent-launcher', () => ({ ActivityAction: { APP_NOTIFICATION_SETTINGS: 'settings' }, startActivityAsync: mocks.open }));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async (key: string) => mocks.store.get(key), setItem: async (key: string, value: string) => { mocks.store.set(key, value); } } }));
vi.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 4, NONE: 0 }, AndroidNotificationVisibility: { PRIVATE: 0 }, IosAuthorizationStatus: { PROVISIONAL: 3 },
  setNotificationHandler: vi.fn(), setNotificationChannelAsync: vi.fn(),
  getNotificationChannelAsync: async () => ({ importance: mocks.importance }),
  getPermissionsAsync: async () => ({ granted: mocks.granted, canAskAgain: true }),
  requestPermissionsAsync: mocks.request,
}));
vi.mock('@/lib/local-model-server', () => ({ localModelServer: {} }));
vi.mock('gassar-device-telemetry', () => ({ hasNativeServerService: () => true, isNotificationChannelEnabled: () => mocks.importance !== 0 }));
import { requestLocalServerNotificationPermission, getLocalServerNotificationPermission, openLocalServerNotificationSettings } from '../lib/local-server-notifications';
beforeEach(() => { mocks.store.clear(); mocks.granted = false; mocks.importance = 4; mocks.request.mockReset(); mocks.open.mockClear(); });
describe('notification consent', () => {
  it('does not repeat the system prompt after denial', async () => {
    mocks.request.mockResolvedValue({ granted: false });
    expect(await requestLocalServerNotificationPermission()).toBe(false);
    expect(await requestLocalServerNotificationPermission()).toBe(false);
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });
  it('recognizes approval from system settings without another prompt', async () => {
    mocks.granted = true;
    expect(await requestLocalServerNotificationPermission()).toBe(true);
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it('shows disabled when the server channel is blocked', async () => {
    mocks.granted = true; mocks.importance = 0;
    expect(await getLocalServerNotificationPermission()).toBe(false);
  });
  it('opens notification settings for this app only', async () => {
    await openLocalServerNotificationSettings();
    expect(mocks.open).toHaveBeenCalledWith('settings', { extra: { 'android.provider.extra.APP_PACKAGE': 'com.gassar.test' } });
  });
});
