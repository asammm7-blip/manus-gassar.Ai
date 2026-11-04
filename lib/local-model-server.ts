import { Platform } from 'react-native';
import * as Network from 'expo-network';
import { localModelManager } from '@/lib/local-model-manager';
import { parseHttpRequest } from '@/lib/local-server-protocol';
export { parseHttpRequest } from '@/lib/local-server-protocol';

export const DEFAULT_LOCAL_SERVER_PORT = 8765;

export type LocalServerStatus = 'stopped' | 'starting' | 'running' | 'paused' | 'error';
export type LocalServerState = {
  status: LocalServerStatus;
  port: number;
  host: string;
  token: string;
  url: string;
  error?: string;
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
};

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
  private server: LocalServerLike | null = null;
  private listeners = new Set<Listener>();

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): LocalServerState { return this.state; }

  private update(patch: Partial<LocalServerState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener(this.state));
  }

  async start(port = DEFAULT_LOCAL_SERVER_PORT): Promise<LocalServerState> {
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
      return this.state;
    } catch (error) {
      this.update({ status: 'error', error: String(error) });
      throw error;
    }
  }

  stop() {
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
        if (request.headers.authorization !== `Bearer ${token}`) { socket.write(jsonResponse(401, { error: { message: 'Invalid local server token', type: 'authentication_error' } })); socket.destroy(); return; }
        if (this.state.status === 'paused') { socket.write(jsonResponse(503, { error: { message: 'Local server is paused', type: 'server_paused' } })); socket.destroy(); return; }
        if (request.method === 'GET' && request.path === '/v1/models') {
          const model = localModelManager.getActiveModel();
          socket.write(jsonResponse(200, { object: 'list', data: model ? [{ id: model.name, object: 'model', owned_by: 'gassar-local' }] : [] }));
          socket.destroy();
          return;
        }
        if (request.method === 'POST' && request.path === '/v1/chat/completions') {
          const body = JSON.parse(request.body) as { messages?: Array<{ role: 'system' | 'user' | 'assistant'; content: unknown }>; max_tokens?: number; temperature?: number; stream?: boolean };
          if (body.stream) throw new Error('stream=true غير مدعوم بعد؛ استخدم stream=false.');
          const messages = body.messages || [];
          const system = messages.find((message) => message.role === 'system')?.content;
          const history = messages.filter((message) => message.role !== 'system' && message !== messages[messages.length - 1]).map((message) => ({ role: message.role as 'user' | 'assistant', content: textContent(message.content) }));
          const latest = messages.at(-1);
          if (!latest || latest.role !== 'user') throw new Error('يجب أن تنتهي messages برسالة user.');
          const text = await localModelManager.generateResponseWithModel(textContent(latest.content), { systemInstructions: system ? textContent(system) : undefined, history, nPredict: body.max_tokens, temperature: body.temperature });
          const model = localModelManager.getActiveModel();
          socket.write(jsonResponse(200, { id: `chatcmpl-${Date.now()}`, object: 'chat.completion', model: model?.name || 'gassar-local', choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }] }));
          socket.destroy();
          return;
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
}

function textContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((part) => typeof part === 'string' ? part : (part as { text?: string }).text || '').join('\n');
  return String(content ?? '');
}

export const localModelServer = new LocalModelServer();
