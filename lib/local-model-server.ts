import { Platform } from 'react-native';
import * as Network from 'expo-network';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { localModelManager } from '@/lib/local-model-manager';
import { parseHttpRequest } from '@/lib/local-server-protocol';
export { parseHttpRequest } from '@/lib/local-server-protocol';

export const DEFAULT_LOCAL_SERVER_PORT = 8765;
const LOCAL_SERVER_SETTINGS_KEY = 'gassar_local_server_settings';

export type LocalServerStatus = 'stopped' | 'starting' | 'running' | 'paused' | 'error';
export type LocalServerState = {
  status: LocalServerStatus;
  port: number;
  host: string;
  token: string;
  url: string;
  error?: string;
  metrics: LocalServerMetrics;
};

export type LocalServerMetrics = {
  activeSessions: number;
  totalRequests: number;
  totalTokens: number;
  tokensPerSecond: number;
  lastLatencyMs: number;
  memory: { available: boolean; usedBytes?: number; totalBytes?: number; swapUsedBytes?: number };
  cpuUsage?: number;
  temperatureC?: number;
  telemetrySource: 'native-android' | 'unavailable';
};

export type LocalServerSettings = {
  port: number;
  requireAuth: boolean;
};

type Listener = (state: LocalServerState) => void;
type TcpSocketLike = {
  write: (data: string) => void;
  destroy: () => void;
  on: (event: string, handler: (...args: any[]) => void) => void;
};

type LocalServerLike = {
  listen: (options: { port: number; host: string }) => LocalServerLike;
  close: () => void;
  on: (event: string, handler: (...args: any[]) => void) => void;
};

type TcpModuleLike = {
  createServer: (handler: (socket: TcpSocketLike) => void) => LocalServerLike;
};

const initialState: LocalServerState = {
  status: 'stopped',
  port: DEFAULT_LOCAL_SERVER_PORT,
  host: '127.0.0.1',
  token: '',
  url: '',
  metrics: {
    activeSessions: 0,
    totalRequests: 0,
    totalTokens: 0,
    tokensPerSecond: 0,
    lastLatencyMs: 0,
    memory: { available: false },
    telemetrySource: 'unavailable',
  },
};

const defaultSettings: LocalServerSettings = { port: DEFAULT_LOCAL_SERVER_PORT, requireAuth: true };

function makeToken(): string {
  return `gassar_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function jsonResponse(status: number, body: unknown): string {
  const payload = JSON.stringify(body);
  return `HTTP/1.1 ${status} ${status === 200 ? 'OK' : 'Error'}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${byteLength(payload)}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n${payload}`;
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export class LocalModelServer {
  private state: LocalServerState = initialState;
  private settings: LocalServerSettings = defaultSettings;
  private settingsReady: Promise<void>;
  private server: LocalServerLike | null = null;
  private telemetryTimer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<Listener>();

  constructor() {
    this.settingsReady = this.loadSettings();
  }

  private async loadSettings(): Promise<void> {
    if (Platform.OS === 'web') return;
    try {
      const saved = await AsyncStorage.getItem(LOCAL_SERVER_SETTINGS_KEY);
      if (saved) this.settings = { ...defaultSettings, ...JSON.parse(saved) };
      this.update({ port: this.settings.port });
    } catch {
      this.settings = defaultSettings;
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): LocalServerState { return this.state; }

  getSettings(): LocalServerSettings { return { ...this.settings }; }

  async updateSettings(patch: Partial<LocalServerSettings>): Promise<LocalServerSettings> {
    const next = { ...this.settings, ...patch };
    if (!Number.isInteger(next.port) || next.port < 1024 || next.port > 65535) throw new Error('المنفذ يجب أن يكون بين 1024 و65535.');
    this.settings = next;
    await AsyncStorage.setItem(LOCAL_SERVER_SETTINGS_KEY, JSON.stringify(next));
    this.update({ port: next.port });
    return this.getSettings();
  }

  private update(patch: Partial<LocalServerState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener(this.state));
  }

  async start(port = DEFAULT_LOCAL_SERVER_PORT): Promise<LocalServerState> {
    await this.settingsReady;
    if (port === DEFAULT_LOCAL_SERVER_PORT && this.settings.port !== DEFAULT_LOCAL_SERVER_PORT) port = this.settings.port;
    if (Platform.OS === 'web') throw new Error('الخادم المحلي يعمل داخل Development Build على Android/iOS فقط.');
    if (this.state.status === 'running' || this.state.status === 'paused') return this.state;
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('المنفذ يجب أن يكون بين 1024 و65535.');
    const active = localModelManager.getActiveModel();
    if (!active || active.source === 'cloud') throw new Error('فعّل نموذج GGUF محلياً قبل تشغيل الخادم.');

    this.update({ status: 'starting', port, error: undefined });
    try {
      // require هنا مقصود: منع تحميل وحدة TCP الأصلية أثناء تصدير Web/SSR.
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const TcpSocket = require('react-native-tcp-socket') as TcpModuleLike;
      const token = makeToken();
      const host = (await Network.getIpAddressAsync()).trim() || '127.0.0.1';
      const server = TcpSocket.createServer((socket) => this.handleSocket(socket, token));
      server.on('error', (error: Error) => this.update({ status: 'error', error: error.message }));
      server.listen({ port, host: '0.0.0.0' });
      this.server = server;
      this.update({ status: 'running', host, token, port, url: `http://${host}:${port}` });
      this.startTelemetryPolling();
      return this.state;
    } catch (error) {
      this.update({ status: 'error', error: String(error) });
      throw error;
    }
  }

  stop() {
    if (this.telemetryTimer) clearInterval(this.telemetryTimer);
    this.telemetryTimer = null;
    this.server?.close();
    this.server = null;
    this.update({ ...initialState });
  }

  pause() {
    if (this.state.status === 'running') this.update({ status: 'paused' });
  }

  resume() {
    if (this.state.status === 'paused') this.update({ status: 'running', error: undefined });
  }

  private handleSocket(socket: TcpSocketLike, token: string) {
    let buffer = '';
    socket.on('data', async (chunk: string | Uint8Array) => {
      buffer += typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);
      const request = parseHttpRequest(buffer);
        if (!request) return;
      buffer = '';
      try {
        if (request.method === 'OPTIONS') { socket.write(jsonResponse(200, { ok: true })); socket.destroy(); return; }
        if (request.method === 'GET' && request.path === '/') {
          socket.write(htmlResponse(this.state));
          socket.destroy();
          return;
        }
        if (this.settings.requireAuth && request.headers.authorization !== `Bearer ${token}`) { socket.write(jsonResponse(401, { error: { message: 'Invalid local server token', type: 'authentication_error' } })); socket.destroy(); return; }
        if (this.state.status === 'paused') { socket.write(jsonResponse(503, { error: { message: 'Local server is paused', type: 'server_paused' } })); socket.destroy(); return; }
        if (request.method === 'GET' && request.path === '/v1/models') {
          const model = localModelManager.getActiveModel();
          socket.write(jsonResponse(200, { object: 'list', data: model ? [{ id: model.name, object: 'model', owned_by: 'gassar-local' }] : [] }));
          socket.destroy();
          return;
        }
        if (request.method === 'GET' && request.path === '/api/tags') {
          const model = localModelManager.getActiveModel();
          socket.write(jsonResponse(200, { models: model ? [{ name: model.name, model: model.name, modified_at: new Date().toISOString() }] : [] }));
          socket.destroy();
          return;
        }
        if (request.method === 'POST' && (request.path === '/v1/chat/completions' || request.path === '/api/chat')) {
          const body = JSON.parse(request.body) as { messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: unknown }>; prompt?: string; max_tokens?: number; temperature?: number; stream?: boolean };
          if (body.stream) throw new Error('stream=true غير مدعوم بعد؛ استخدم stream=false.');
          const messages = body.messages || (body.prompt ? [{ role: 'user' as const, content: body.prompt }] : []);
          const system = messages.find((message) => message.role === 'system')?.content;
          const history = messages.filter((message) => message.role !== 'system' && message !== messages[messages.length - 1]).map((message) => ({ role: message.role as 'user' | 'assistant', content: textContent(message.content) }));
          const latest = messages.at(-1);
          if (!latest || latest.role !== 'user') throw new Error('يجب أن تنتهي messages برسالة user.');
          const startedAt = Date.now();
          let requestTokens = 0;
          this.updateMetrics({ activeSessions: this.state.metrics.activeSessions + 1, totalRequests: this.state.metrics.totalRequests + 1 });
          try {
            const text = await localModelManager.generateResponseWithModel(textContent(latest.content), {
              systemInstructions: system ? textContent(system) : undefined,
              history,
              nPredict: body.max_tokens,
              temperature: body.temperature,
              onToken: () => {
                requestTokens += 1;
                this.updateMetrics({ totalTokens: this.state.metrics.totalTokens + 1 });
              },
            });
            const elapsed = Math.max(1, Date.now() - startedAt);
            this.updateMetrics({
              activeSessions: Math.max(0, this.state.metrics.activeSessions - 1),
              tokensPerSecond: Number((requestTokens / (elapsed / 1000)).toFixed(2)),
              lastLatencyMs: elapsed,
            });
            const model = localModelManager.getActiveModel();
            const response = request.path === '/api/chat'
              ? { model: model?.name || 'gassar-local', message: { role: 'assistant', content: text }, done: true, eval_count: requestTokens }
              : { id: `chatcmpl-${Date.now()}`, object: 'chat.completion', model: model?.name || 'gassar-local', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }] };
            socket.write(jsonResponse(200, response));
            socket.destroy();
            return;
          } catch (error) {
            this.updateMetrics({ activeSessions: Math.max(0, this.state.metrics.activeSessions - 1) });
            throw error;
          }
        }
        socket.write(jsonResponse(404, { error: { message: 'Endpoint not found' } }));
        socket.destroy();
      } catch (error) {
        socket.write(jsonResponse(400, { error: { message: String(error), type: 'invalid_request_error' } }));
        socket.destroy();
      }
    });
    socket.on('error', () => socket.destroy());
  }

  private updateMetrics(patch: Partial<LocalServerMetrics>): void {
    this.update({ metrics: { ...this.state.metrics, ...patch } });
  }

  private startTelemetryPolling(): void {
    if (Platform.OS === 'web' || this.telemetryTimer) return;
    void this.refreshTelemetry();
    this.telemetryTimer = setInterval(() => { void this.refreshTelemetry(); }, 2000);
  }

  private async refreshTelemetry(): Promise<void> {
    try {
      const telemetry = await import('gassar-device-telemetry');
      const sample = telemetry.getDeviceTelemetry();
      if (!sample) return;
      this.updateMetrics({
        memory: { available: true, ...sample.memory },
        cpuUsage: sample.cpuUsage,
        temperatureC: sample.temperatureC ?? undefined,
        telemetrySource: 'native-android',
      });
    } catch {
      this.updateMetrics({ telemetrySource: 'unavailable' });
    }
  }
}

function textContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((part) => typeof part === 'string' ? part : (part as { text?: string }).text || '').join('\n');
  return String(content ?? '');
}

function htmlResponse(state: LocalServerState): string {
  const model = localModelManager.getActiveModel()?.name || 'لا يوجد نموذج نشط';
  const html = '<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Gassar.AI Local Server</title><style>body{font-family:system-ui;background:#0d1224;color:#edf2ff;max-width:760px;margin:0 auto;padding:28px}main{background:#17213b;border:1px solid #2d3d66;border-radius:20px;padding:24px}h1{color:#8db5ff}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}.item{background:#10182e;border-radius:14px;padding:14px}.label{color:#91a2c5;font-size:12px}.value{font-size:18px;font-weight:700;margin-top:5px}code{display:block;background:#0b1020;padding:12px;border-radius:10px;direction:ltr;text-align:left;overflow:auto}@media(max-width:520px){.grid{grid-template-columns:1fr}}</style><main><h1>Gassar.AI · الخادم المحلي</h1><p>الخادم يعمل عبر شبكة الهاتف المحلية ويدعم OpenAI-compatible وOllama.</p><div class="grid"><div class="item"><div class="label">الحالة</div><div class="value">' + state.status + '</div></div><div class="item"><div class="label">النموذج</div><div class="value">' + model + '</div></div><div class="item"><div class="label">الجلسات النشطة</div><div class="value">' + state.metrics.activeSessions + '</div></div><div class="item"><div class="label">Token/s</div><div class="value">' + state.metrics.tokensPerSecond + '</div></div></div><h2>نقاط الاتصال</h2><code>OpenAI: ' + state.url + '/v1\nOllama: ' + state.url + '/api</code></main></html>';
  return 'HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ' + byteLength(html) + '\r\nConnection: close\r\n\r\n' + html;
}

export const localModelServer = new LocalModelServer();
