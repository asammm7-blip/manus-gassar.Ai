import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server } from 'node:net';

const native = vi.hoisted(() => ({
  updateServerService: vi.fn(),
  stopServerService: vi.fn(),
  getDeviceTelemetry: vi.fn(async () => null),
}));

vi.mock('react-native', () => ({ Platform: { OS: 'android' }, AppState: { currentState: 'active' } }));
vi.mock('expo-network', () => ({ getIpAddressAsync: async () => '192.168.1.9' }));
vi.mock('expo-crypto', () => ({ randomUUID: () => 'test-id' }));
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///tmp/',
  documentDirectory: 'file:///tmp/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  makeDirectoryAsync: async () => undefined,
  writeAsStringAsync: async () => undefined,
  deleteAsync: async () => undefined,
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => undefined } }));
vi.mock('react-native-tcp-socket', () => ({ default: { createServer: (handler: any) => createServer(handler) } }));
vi.mock('gassar-device-telemetry', () => ({
  updateServerService: native.updateServerService,
  stopServerService: native.stopServerService,
  getDeviceTelemetry: native.getDeviceTelemetry,
}));
vi.mock('@/lib/local-model-manager', () => ({ localModelManager: {
  getActiveModel: () => ({ name: 'lifecycle.gguf', id: 'lifecycle', isLoaded: true, source: 'local' }),
  isGenerating: () => false,
  stopGeneration: async () => undefined,
  generateResponseWithModel: async () => 'ok',
} }));

import { LocalModelServer } from '../lib/local-model-server';

async function findFreePort(): Promise<number> {
  const listener: Server = createServer();
  await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve));
  const address = listener.address() as { port: number };
  await new Promise<void>(resolve => listener.close(() => resolve()));
  return address.port;
}

describe('local server Android lifecycle', () => {
  let server: LocalModelServer;

  beforeEach(async () => {
    vi.clearAllMocks();
    native.stopServerService.mockResolvedValue(undefined);
    server = new LocalModelServer();
    await server.ready;
    const port = await findFreePort();
    let dashboardPort = await findFreePort();
    while (dashboardPort === port) dashboardPort = await findFreePort();
    await server.updateSettings({ port, dashboardPort, bindHost: '127.0.0.1' });
  });

  afterEach(() => {
    if (server.getState().status !== 'stopped') server.stop();
  });

  it('serializes a pending native start before stopping and never resurrects the server', async () => {
    const nativeEvents: string[] = [];
    let signalStarted!: () => void;
    let finishUpdate!: () => void;
    const updateStarted = new Promise<void>(resolve => { signalStarted = resolve; });
    native.updateServerService.mockImplementation(() => {
      nativeEvents.push('start');
      signalStarted();
      return new Promise<void>(resolve => { finishUpdate = resolve; });
    });
    native.stopServerService.mockImplementation(async () => { nativeEvents.push('stop'); });

    const starting = server.start();
    await updateStarted;
    server.stop();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(native.stopServerService).not.toHaveBeenCalled();

    finishUpdate();
    await expect(starting).rejects.toThrow('تم إلغاء تشغيل الخادم.');
    await vi.waitFor(() => expect(native.stopServerService).toHaveBeenCalledTimes(1));
    expect(nativeEvents).toEqual(['start', 'stop']);
    expect(server.getState().status).toBe('stopped');
  });
});
