import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { createConnection, createServer, type Server as NodeServer } from 'node:net';
import { randomUUID } from 'node:crypto';
import * as FileSystem from 'expo-file-system/legacy';
import { LocalModelServer } from '../lib/local-model-server';
import { localModelManager } from '../lib/local-model-manager';

vi.mock('react-native', () => ({ Platform: { OS: 'ios' }, AppState: { currentState: 'active' } }));
vi.mock('expo-network', () => ({ getIpAddressAsync: async () => '127.0.0.1' }));
vi.mock('expo-crypto', () => ({ randomUUID: () => randomUUID() }));
vi.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///tmp/',
  documentDirectory: 'file:///tmp/',
  EncodingType: { Base64: 'base64', UTF8: 'utf8' },
  makeDirectoryAsync: async () => undefined,
  writeAsStringAsync: async () => undefined,
  readAsStringAsync: vi.fn(async () => ''),
  getInfoAsync: vi.fn(async (uri: string) => ({ exists: true, isDirectory: false, size: uri.includes('oversized') ? 20 * 1024 * 1024 + 1 : 128 })),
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
afterEach(() => { server.stop(); vi.restoreAllMocks(); });

describe('local server HTTP integration with mocked GGUF', () => {
  it('opens both listening ports before reporting running', () => {
    expect(server.getState().status).toBe('running');
    expect(server.getState().dashboardUrl).not.toBe(server.getState().url);
  });
  it('assembles a fragmented TCP request and UTF-8 body before parsing once', async () => {
    const body = JSON.stringify({ messages: [{ role: 'user', content: 'اختبار مجزأ' }] });
    const bodyBytes = Buffer.from(body, 'utf8');
    const header = `POST /v1/chat/completions HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: ${auth().Authorization}\r\nContent-Type: application/json\r\nContent-Length: ${bodyBytes.byteLength}\r\n\r\n`;
    const connection = createConnection(Number(new URL(server.getState().url).port), '127.0.0.1');
    const responsePromise = new Promise<string>((resolve, reject) => {
      let response = '';
      connection.on('data', chunk => { response += chunk.toString(); });
      connection.on('end', () => resolve(response));
      connection.on('error', reject);
    });
    connection.write(header.slice(0, 19));
    connection.write(header.slice(19));
    for (let offset = 0; offset < bodyBytes.length; offset += 5)
      connection.write(bodyBytes.subarray(offset, offset + 5));
    connection.end();
    const response = await responsePromise;
    expect(response).toContain('HTTP/1.1 200 OK');
    expect(response).toContain('مرحباً');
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
  it('forwards supported sampler settings, including XTC probability, to local generation', async () => {
    const generateSpy = vi.spyOn(localModelManager, 'generateResponseWithModel').mockImplementation(async (_prompt, options: any) => {
      expect(options).toMatchObject({ minP: 0.2, typicalP: 0.8, xtcThreshold: 0.25, xtcProbability: 0.4, penaltyRepeat: 1.1, penaltyLastN: 32 });
      return 'ok';
    });
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, { method: 'POST', headers: auth(), body: JSON.stringify({
      min_p: 0.2, typical_p: 0.8, xtc_threshold: 0.25, xtc_probability: 0.4, repeat_penalty: 1.1, repeat_last_n: 32,
      messages: [{ role: 'user', content: 'sampler' }],
    }) });
    expect(response.status).toBe(200);
    expect(generateSpy).toHaveBeenCalledOnce();
  });
  it('forwards llama.rn chat, thinking, and parallel tool settings', async () => {
    const generateSpy = vi.spyOn(localModelManager, 'generateResponseWithModel').mockImplementation(async (_prompt, options: any) => {
      expect(options).toMatchObject({
        parallelToolCalls: true,
        chatTemplate: '{{ messages }}',
        chatTemplateKwargs: { add_generation_prompt: true },
        forcePureContent: true,
        enableThinking: false,
      });
      return 'ok';
    });
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, { method: 'POST', headers: auth(), body: JSON.stringify({
      parallel_tool_calls: true,
      chat_template: '{{ messages }}',
      chat_template_kwargs: { add_generation_prompt: true },
      force_pure_content: true,
      enable_thinking: false,
      messages: [{ role: 'user', content: 'options' }],
    }) });
    expect(response.status).toBe(200);
    expect(generateSpy).toHaveBeenCalledOnce();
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
  it('rejects requests above the configured per-minute limit', async () => {
    (server as any).settings.maxRequestsPerMinute = 1;
    const first = await fetch(`${server.getState().url}/v1/models`, { headers: auth() });
    const second = await fetch(`${server.getState().url}/v1/models`, { headers: auth() });
    expect(first.status).toBe(200);
    expect(second.status).toBe(429);
    expect(await second.json()).toMatchObject({ error: { message: 'Rate limit exceeded' } });
  });
  it('does not let an unauthenticated request exhaust the authorized request quota', async () => {
    (server as any).settings.maxRequestsPerMinute = 1;
    const unauthorized = await fetch(`${server.getState().url}/v1/models`);
    const authorized = await fetch(`${server.getState().url}/v1/models`, { headers: auth() });
    expect(unauthorized.status).toBe(401);
    expect(authorized.status).toBe(200);
  });
  it('deletes materialized media when request options fail validation', async () => {
    const deleteSpy = vi.spyOn(FileSystem, 'deleteAsync');
    const writeSpy = vi.spyOn(FileSystem, 'writeAsStringAsync');
    const generateSpy = vi.spyOn(localModelManager, 'generateResponseWithModel');
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'POST', headers: auth(),
      body: JSON.stringify({ max_tokens: 0, messages: [{ role: 'user', content: [
        { type: 'text', text: 'inspect this' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,aGVsbG8=' } },
      ] }] }),
    });
    expect(response.status).toBe(400);
    expect(writeSpy).toHaveBeenCalled();
    const path = writeSpy.mock.calls.at(-1)?.[0];
    expect(path).toBeTruthy();
    expect(deleteSpy).toHaveBeenCalledWith(path, { idempotent: true });
    expect(generateSpy).not.toHaveBeenCalled();
  });
  it('cleans materialized media when writing the streaming response header fails', async () => {
    const writeFileSpy = vi.spyOn(FileSystem, 'writeAsStringAsync');
    const deleteSpy = vi.spyOn(FileSystem, 'deleteAsync');
    const socket = {
      write: vi.fn(() => { throw new Error('socket write failed'); }),
      end: vi.fn(),
      on: vi.fn(),
      destroy: vi.fn(),
    };
    await (server as any).route({
      method: 'POST', path: '/v1/chat/completions',
      headers: { authorization: `Bearer ${server.getState().token}` },
      body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: [
        { type: 'text', text: 'inspect this' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,aGVsbG8=' } },
      ] }] }),
    }, socket, server.getState().token, false, (server as any).epoch);
    const path = writeFileSpy.mock.calls.at(-1)?.[0];
    expect(path).toBeTruthy();
    expect(socket.write).toHaveBeenCalledOnce();
    expect(deleteSpy).toHaveBeenCalledWith(path, { idempotent: true });
  });
  it('deletes a partial media file when writing its Base64 contents fails', async () => {
    const writeSpy = vi.spyOn(FileSystem, 'writeAsStringAsync').mockRejectedValue(new Error('disk full'));
    const deleteSpy = vi.spyOn(FileSystem, 'deleteAsync');
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'POST', headers: auth(),
      body: JSON.stringify({ messages: [{ role: 'user', content: [
        { type: 'text', text: 'inspect this' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,aGVsbG8=' } },
      ] }] }),
    });
    expect(response.status).toBe(400);
    const attemptedPath = writeSpy.mock.calls.at(-1)?.[0];
    expect(attemptedPath).toBeTruthy();
    expect(deleteSpy).toHaveBeenCalledWith(attemptedPath, { idempotent: true });
  });
  it('does not start more history materializations after one fails', async () => {
    const materialize = vi.spyOn(server as any, 'materializeContent').mockImplementation(async (content: any) => {
      if (content === 'bad-history') throw new Error('cannot prepare history');
      return 'prepared';
    });
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'POST', headers: auth(),
      body: JSON.stringify({ messages: [
        { role: 'user', content: 'bad-history' },
        { role: 'assistant', content: 'must-not-start' },
        { role: 'user', content: 'latest' },
      ] }),
    });
    expect(response.status).toBe(400);
    expect(materialize.mock.calls.map(([content]) => content)).toEqual(['bad-history']);
  });
  it('does not start inference after disconnect during attachment preparation', async () => {
    const generateSpy = vi.spyOn(localModelManager, 'generateResponseWithModel');
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    const materialize = vi.spyOn(server as any, 'materializeContent').mockImplementation(async () => {
      await gate;
      return 'prepared';
    });
    const body = JSON.stringify({ messages: [{ role: 'user', content: 'wait for preparation' }] });
    const connection = createConnection(Number(new URL(server.getState().url).port), '127.0.0.1');
    connection.write(`POST /v1/chat/completions HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: ${auth().Authorization}\r\nContent-Type: application/json\r\nContent-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`);
    await vi.waitFor(() => expect(materialize).toHaveBeenCalled());
    connection.destroy();
    await vi.waitFor(() => expect((server as any).sockets.size).toBe(0));
    release();
    await vi.waitFor(() => expect((server as any).inferenceSocket).toBeNull());
    expect(generateSpy).not.toHaveBeenCalled();
  });
  it.each(['file:///etc/passwd', 'file:///tmp/../etc/passwd'])('rejects app-external or traversing file URI %s', async uri => {
    const generateSpy = vi.spyOn(localModelManager, 'generateResponseWithModel');
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'POST', headers: auth(),
      body: JSON.stringify({ messages: [{ role: 'user', content: [
        { type: 'image_url', image_url: { url: uri } },
      ] }] }),
    });
    expect(response.status).toBe(400);
    expect(generateSpy).not.toHaveBeenCalled();
  });
  it('checks local media size before forwarding it to GGUF', async () => {
    const infoSpy = vi.spyOn(FileSystem, 'getInfoAsync').mockResolvedValue({
      exists: true, isDirectory: false, size: 12 * 1024 * 1024 + 1,
    } as any);
    const generateSpy = vi.spyOn(localModelManager, 'generateResponseWithModel');
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'POST', headers: auth(),
      body: JSON.stringify({ messages: [{ role: 'user', content: [
        { type: 'image_url', image_url: { url: 'file:///tmp/oversized.png' } },
      ] }] }),
    });
    expect(response.status).toBe(400);
    expect(infoSpy).toHaveBeenCalledWith('file:///tmp/oversized.png');
    expect(generateSpy).not.toHaveBeenCalled();
  });
  it('checks a local document size before reading the file into memory', async () => {
    const infoSpy = vi.spyOn(FileSystem, 'getInfoAsync').mockResolvedValue({
      exists: true, isDirectory: false, size: 20 * 1024 * 1024 + 1,
    } as any);
    const readSpy = vi.spyOn(FileSystem, 'readAsStringAsync');
    const response = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'POST', headers: auth(),
      body: JSON.stringify({ messages: [{ role: 'user', content: [
        { type: 'file', file_data: 'file:///tmp/oversized.pdf', filename: 'large.pdf', mime_type: 'application/pdf' },
      ] }] }),
    });
    expect(response.status).toBe(400);
    expect(infoSpy).toHaveBeenCalledWith('file:///tmp/oversized.pdf');
    expect(readSpy).not.toHaveBeenCalled();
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
  it('stops generation and closes the stream when socket backpressure rejects a token', async () => {
    const stopSpy = vi.spyOn(localModelManager, 'stopGeneration');
    const socket = {
      write: vi.fn().mockReturnValueOnce(true).mockReturnValue(false),
      end: vi.fn(),
      on: vi.fn(),
      destroy: vi.fn(),
    };
    await (server as any).route({
      method: 'POST', path: '/v1/chat/completions',
      headers: { authorization: `Bearer ${server.getState().token}` },
      body: JSON.stringify({ stream: true, messages: [{ role: 'user', content: 'backpressure' }] }),
    }, socket, server.getState().token, false, (server as any).epoch);
    expect(stopSpy).toHaveBeenCalled();
    expect(socket.end).toHaveBeenCalled();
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
  it('releases the generation lease after rejecting an invalid request', async () => {
    const invalid = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'POST', headers: auth(), body: JSON.stringify({}),
    });
    expect(invalid.status).toBe(400);
    const valid = await fetch(`${server.getState().url}/v1/chat/completions`, {
      method: 'POST', headers: auth(), body: JSON.stringify({ messages: [{ role: 'user', content: 'recover' }] }),
    });
    expect(valid.status).toBe(200);
  });
  it('rejects unsupported message parts before materializing attachments', async () => {
    const result = await fetch(`${server.getState().url}/v1/chat/completions`, { method: 'POST', headers: auth(), body: JSON.stringify({ messages: [{ role: 'user', content: [{ type: 'video_url', video_url: { url: 'file:///tmp/video.mp4' } }] }] }) });
    expect(result.status).toBe(400);
  });
  it('rejects changing settings while serving', async () => {
    await expect(server.updateSettings({ port: 4444 })).rejects.toThrow();
  });
});
