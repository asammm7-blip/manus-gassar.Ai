import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createServer, type Server as NodeServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import { LocalModelServer } from '../lib/local-model-server';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: { currentState: 'active' } }));
vi.mock('expo-network', () => ({ getIpAddressAsync: async () => '127.0.0.1' }));
vi.mock('expo-crypto', () => ({ randomUUID: () => randomUUID() }));
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///tmp/',
  documentDirectory: 'file:///tmp/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  makeDirectoryAsync: async () => undefined,
  writeAsStringAsync: async () => undefined,
  deleteAsync: async () => undefined,
}));
vi.mock('@react-native-async-storage/async-storage', () => ({ default: { getItem: async () => null, setItem: async () => undefined } }));
vi.mock('react-native-tcp-socket', () => ({ default: { createServer: (callback: any) => createServer(callback) } }));
vi.mock('@/lib/local-model-manager', () => ({ localModelManager: {
  getActiveModel: () => ({ name: 'test.gguf', isLoaded: true, size: 512, multimodalProjector: 'file:///tmp/mmproj.gguf', capabilities: { vision: true, thinking: false, tools: true, embeddings: false, audioInput: false } }),
  isGenerating: () => false,
  stopGeneration: async () => undefined,
  generateResponseWithModel: async (_prompt: string, options: any) => {
    options.onToken?.('مر'); options.onToken?.('حباً');
    options.onStats?.({ tokens: 7, tokensPerSecond: 14 });
    return 'مرحباً';
  },
} }));
let server: LocalModelServer;
async function port(): Promise<number> {
  const listener = createServer();
  await new Promise<void>(resolve => listener.listen(0, '127.0.0.1', resolve));
  const value = (listener.address() as { port: number }).port;
  await new Promise<void>(resolve => listener.close(() => resolve()));
  return value;
}
async function distinctPorts(): Promise<[number, number]> {
  const first = await port();
  let second = await port();
  while (second === first) second = await port();
  return [first, second];
}
const auth = () => ({ Authorization: `Bearer ${server.getState().token}`, 'Content-Type': 'application/json' });
beforeEach(async () => {
  server = new LocalModelServer(); await server.ready;
  const [apiPort, dashboardPort] = await distinctPorts();
  await server.updateSettings({ port: apiPort, dashboardPort, bindHost: '127.0.0.1' });
  await server.start();
});
afterEach(() => server.stop());

describe('local server HTTP integration with mocked GGUF', () => {
  it('opens both listening ports before reporting running', () => {
    expect(server.getState().status).toBe('running');
    expect(server.getState().dashboardUrl).not.toBe(server.getState().url);
  });
  it('protects API and status with bearer auth', async () => {
    expect((await fetch(`${server.getState().url}/v1/models`)).status).toBe(401);
    expect((await fetch(`${server.getState().dashboardUrl}/server/status`)).status).toBe(401);
  });
  it('serves a dashboard without leaking the token', async () => {
    const text = await (await fetch(server.getState().dashboardUrl)).text();
    expect(text).toContain('Gassar.AI'); expect(text).not.toContain(server.getState().token);
  });
  it('lists the loaded model in OpenAI and Ollama', async () => {
    const first = await (await fetch(`${server.getState().url}/v1/models`, { headers: auth() })).json();
    const second = await (await fetch(`${server.getState().url}/api/tags`, { headers: auth() })).json();
    expect(first.data[0].id).toBe('test.gguf'); expect(second.models[0].name).toBe('test.gguf');
  });
  it('returns text and counts actual stats, not two callback chunks as two tokens', async () => {
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, { method: 'POST', headers: auth(), body: JSON.stringify({ messages: [{ role: 'user', content: 'أهلاً' }] }) });
    expect(response.status).toBe(200); expect((await response.json()).choices[0].message.content).toBe('مرحباً');
    expect(server.getState().metrics).toMatchObject({ activeSessions: 0, totalTokens: 7, tokensPerSecond: 14, totalRequests: 1 });
  });
  it('rejects a concurrent inference while the first request is being prepared', async () => {
    const url = `${server.getState().url}/v1/chat/completions`;
    const request = () => fetch(url, { method: 'POST', headers: auth(), body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }) });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const materialize = vi.spyOn(server as any, 'materializeContent').mockImplementation(async () => { await gate; return 'hi'; });
    const first = request();
    await vi.waitFor(() => expect(materialize).toHaveBeenCalled());
    const second = await request();
    expect(second.status).toBe(429);
    release();
    expect((await first).status).toBe(200);
  });
  it.each(['/api/chat', '/api/generate'])('supports Ollama non-streaming %s', async path => {
    const response = await fetch(`${server.getState().url}${path}`, { method: 'POST', headers: auth(), body: JSON.stringify({ stream: false, prompt: 'hi', messages: [{ role: 'user', content: 'hi' }] }) });
    expect(response.status).toBe(200); expect((await response.json()).done).toBe(true);
  });
  it('streams OpenAI SSE and terminates with DONE', async () => {
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, { method: 'POST', headers: auth(), body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'hi' }] }) });
    expect(response.headers.get('content-type')).toContain('text/event-stream');
    expect(await response.text()).toContain('data: [DONE]');
  });
  it('uses the requesting permitted origin for preflight and streaming responses', async () => {
    const origin = 'http://localhost:8097';
    const preflight = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.headers.get('access-control-allow-origin')).toBe(origin);
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'POST', headers: { ...auth(), Origin: origin },
      body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'hi' }] }),
    });
    expect(response.headers.get('access-control-allow-origin')).toBe(origin);
    await response.text();
  });
  it('streams Ollama NDJSON with a final done record', async () => {
    const response = await fetch(`${server.getState().url}/api/chat`, { method: 'POST', headers: auth(), body: JSON.stringify({ messages: [{ role: 'user', content: 'hi' }] }) });
    const records = (await response.text()).trim().split('\n').map(text => JSON.parse(text));
    expect(records.at(-1).done).toBe(true); expect(records[0].message.content).toBe('مر');
  });
  it('pauses inference but leaves model discovery and dashboard available', async () => {
    server.pause();
    expect((await fetch(`${server.getState().url}/api/chat`, { method: 'POST', headers: auth(), body: '{}' })).status).toBe(503);
    expect((await fetch(`${server.getState().url}/v1/models`, { headers: auth() })).status).toBe(200);
    server.resume(); expect(server.getState().status).toBe('running');
  });
  it('accepts a Base64 image when Vision and mmproj are active', async () => {
    const result = await fetch(`${server.getState().url}/v1/chat/completions`, { method: 'POST', headers: auth(), body: JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'text', text: 'ما هذه؟' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,aGVsbG8=' } }] }] }) });
    expect(result.status).toBe(200);
  });
  it('rejects remote image input instead of silently fetching it', async () => {
    const result = await fetch(`${server.getState().url}/api/chat`, { method: 'POST', headers: auth(), body: JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/image.png' } }] }] }) });
    expect(result.status).toBe(400);
  });
  it('rejects an empty prompt instead of forwarding undefined content to GGUF', async () => {
    const result = await fetch(`${server.getState().url}/v1/chat/completions`, { method: 'POST', headers: auth(), body: JSON.stringify({}) });
    expect(result.status).toBe(400);
  });
  it('rejects unsupported message parts before materializing attachments', async () => {
    const result = await fetch(`${server.getState().url}/v1/chat/completions`, { method: 'POST', headers: auth(), body: JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'video_url', video_url: { url: 'file:///tmp/video.mp4' } }] }] }) });
    expect(result.status).toBe(400);
  });
  it('rejects changing settings while serving', async () => {
    await expect(server.updateSettings({ port: 4444 })).rejects.toThrow();
  });
});
