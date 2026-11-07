import { AppState, Platform } from "react-native";
import * as Network from "expo-network";
import * as Crypto from "expo-crypto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { localModelManager } from "@/lib/local-model-manager";
import {
  parseHttpRequest,
  httpResponse,
  corsHeaders,
  type HttpRequest,
} from "@/lib/local-server-protocol";
import {
  DEFAULT_SERVER_SETTINGS,
  LOCAL_SERVER_SETTINGS_KEY,
  validateServerSettings,
  type LocalServerSettings,
} from "@/lib/local-server-settings";
export {
  DEFAULT_LOCAL_SERVER_PORT,
  type LocalServerSettings,
} from "@/lib/local-server-settings";
export { parseHttpRequest } from "@/lib/local-server-protocol";

export type LocalServerStatus =
  | "stopped"
  | "starting"
  | "running"
  | "paused"
  | "error";
export type LocalServerMetrics = {
  activeSessions: number;
  totalRequests: number;
  totalTokens: number;
  tokensPerSecond: number;
  lastLatencyMs: number;
  memory: {
    available: boolean;
    usedBytes?: number;
    totalBytes?: number;
    swapUsedBytes?: number;
  };
  cpuUsage?: number;
  temperatureC?: number;
  telemetrySource: "native-android" | "unavailable";
};
export type LocalServerState = {
  status: LocalServerStatus;
  port: number;
  host: string;
  token: string;
  url: string;
  dashboardUrl: string;
  error?: string;
  metrics: LocalServerMetrics;
};
type Socket = {
  write(data: string): void;
  end(data?: string): void;
  destroy(): void;
  on(event: string, handler: (...args: any[]) => void): void;
};
type Server = {
  listen(
    options: { port: number; host: string },
    callback?: () => void,
  ): Server;
  close(callback?: () => void): void;
  on(event: string, handler: (...args: any[]) => void): void;
};
type Tcp = { createServer(handler: (socket: Socket) => void): Server };
const freshMetrics = (): LocalServerMetrics => ({
  activeSessions: 0,
  totalRequests: 0,
  totalTokens: 0,
  tokensPerSecond: 0,
  lastLatencyMs: 0,
  memory: { available: false },
  telemetrySource: "unavailable",
});

export class LocalModelServer {
  readonly ready: Promise<void>;
  private settings = { ...DEFAULT_SERVER_SETTINGS };
  private state: LocalServerState = {
    status: "stopped",
    port: this.settings.port,
    host: "127.0.0.1",
    token: "",
    url: "",
    dashboardUrl: "",
    metrics: freshMetrics(),
  };
  private servers: Server[] = [];
  private sockets = new Set<Socket>();
  private listeners = new Set<(state: LocalServerState) => void>();
  private telemetryTimer: ReturnType<typeof setInterval> | null = null;
  private starting: Promise<LocalServerState> | null = null;
  private nativeStopping: Promise<void> = Promise.resolve();
  private epoch = 0;
  private ownsGeneration = false;
  constructor() {
    this.ready = this.loadSettings();
  }
  private async loadSettings() {
    if (Platform.OS === "web" && typeof window === "undefined") return;
    try {
      const saved = await AsyncStorage.getItem(LOCAL_SERVER_SETTINGS_KEY);
      if (saved) this.settings = validateServerSettings(JSON.parse(saved));
    } catch {
      this.settings = { ...DEFAULT_SERVER_SETTINGS };
    }
    this.update({ port: this.settings.port });
  }
  getState() {
    return this.state;
  }
  getSettings() {
    return { ...this.settings };
  }
  subscribe(listener: (state: LocalServerState) => void) {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }
  private update(patch: Partial<LocalServerState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener(this.state));
  }
  private updateMetrics(patch: Partial<LocalServerMetrics>) {
    this.update({ metrics: { ...this.state.metrics, ...patch } });
  }
  async updateSettings(patch: Partial<LocalServerSettings>) {
    await this.ready;
    if (["running", "paused", "starting"].includes(this.state.status))
      throw new Error("أوقف الخادم قبل تغيير إعداداته.");
    const next = validateServerSettings({ ...this.settings, ...patch });
    await AsyncStorage.setItem(LOCAL_SERVER_SETTINGS_KEY, JSON.stringify(next));
    this.settings = next;
    this.update({ port: next.port });
    return this.getSettings();
  }
  start(port?: number): Promise<LocalServerState> {
    if (this.starting) return this.starting;
    if (["running", "paused"].includes(this.state.status))
      return Promise.resolve(this.state);
    this.starting = this.startInternal(port).finally(() => {
      this.starting = null;
    });
    return this.starting;
  }
  private async startInternal(port?: number): Promise<LocalServerState> {
    await this.ready;
    await this.nativeStopping;
    if (Platform.OS === "web")
      throw new Error(
        "الخادم يعمل داخل بناء Android/iOS أصلي، وليس Expo Go أو Web.",
      );
    if (Platform.OS === "android" && AppState.currentState !== "active")
      throw new Error("ابدأ تشغيل الخادم من نافذة التطبيق المفتوحة.");
    const settings = validateServerSettings({
      ...this.settings,
      ...(port == null ? {} : { port }),
    });
    const model = localModelManager.getActiveModel();
    if (!model?.isLoaded || model.source === "cloud")
      throw new Error("فعّل نموذج GGUF محلياً قبل تشغيل الخادم.");
    const epoch = ++this.epoch;
    this.update({
      status: "starting",
      error: undefined,
      metrics: freshMetrics(),
      port: settings.port,
    });
    try {
      const imported = await import("react-native-tcp-socket");
      const tcp = imported.default as unknown as Tcp;
      const host =
        settings.bindHost === "127.0.0.1"
          ? "127.0.0.1"
          : (await Network.getIpAddressAsync()).trim();
      if (!host || host === "0.0.0.0")
        throw new Error(
          "تعذر تحديد عنوان IP. اتصل بشبكة محلية أو اختر الوصول من الجهاز فقط.",
        );
      const token = `gassar_${Crypto.randomUUID()}${Crypto.randomUUID()}`;
      for (const dashboard of [false, true]) {
        if (epoch !== this.epoch) throw new Error("تم إلغاء تشغيل الخادم.");
        const server = tcp.createServer((socket) =>
          this.handleSocket(socket, token, dashboard, epoch),
        );
        this.servers.push(server);
        await new Promise<void>((resolve, reject) => {
          let listening = false;
          const timer = setTimeout(
            () => reject(new Error("انتهت مهلة فتح المنفذ.")),
            10000,
          );
          server.on("error", (error: Error) => {
            clearTimeout(timer);
            if (!listening) reject(error);
            else if (epoch === this.epoch) this.fail(error);
          });
          server.listen(
            {
              port: dashboard ? settings.dashboardPort : settings.port,
              host: settings.bindHost,
            },
            () => {
              listening = true;
              clearTimeout(timer);
              resolve();
            },
          );
        });
      }
      if (epoch !== this.epoch) throw new Error("تم إلغاء تشغيل الخادم.");
      this.settings = settings;
      const url = `http://${host}:${settings.port}`;
      if (Platform.OS === "android") {
        const native = await import("gassar-device-telemetry");
        await native.updateServerService(url, false, settings.overlayEnabled);
      }
      this.update({
        status: "running",
        host,
        token,
        url,
        dashboardUrl: `http://${host}:${settings.dashboardPort}`,
      });
      void this.refreshTelemetry();
      this.telemetryTimer = setInterval(() => {
        void this.refreshTelemetry();
      }, 2000);
      return this.state;
    } catch (error) {
      if (epoch === this.epoch) this.fail(error);
      throw error;
    }
  }
  private fail(error: unknown) {
    this.stop();
    this.update({
      status: "error",
      error: error instanceof Error ? error.message : String(error),
    });
  }
  stop(): void {
    ++this.epoch;
    if (this.telemetryTimer) clearInterval(this.telemetryTimer);
    this.telemetryTimer = null;
    if (this.ownsGeneration)
      void localModelManager.stopGeneration().catch(() => undefined);
    this.ownsGeneration = false;
    this.sockets.forEach((socket) => socket.destroy());
    this.sockets.clear();
    this.servers.forEach((server) => {
      try {
        server.close();
      } catch {
        /* Already closed */
      }
    });
    this.servers = [];
    if (Platform.OS === "android")
      this.nativeStopping = import("gassar-device-telemetry")
        .then((native) => native.stopServerService())
        .catch(() => undefined);
    this.update({
      status: "stopped",
      port: this.settings.port,
      token: "",
      url: "",
      dashboardUrl: "",
      metrics: { ...this.state.metrics, activeSessions: 0 },
    });
  }
  pause() {
    if (this.state.status === "running") {
      this.update({ status: "paused" });
      void this.syncNativeService();
    }
  }
  resume() {
    if (this.state.status === "paused") {
      this.update({ status: "running" });
      void this.syncNativeService();
    }
  }
  private async syncNativeService() {
    if (Platform.OS !== "android") return;
    try {
      const native = await import("gassar-device-telemetry");
      await native.updateServerService(
        this.state.url,
        this.state.status === "paused",
        this.settings.overlayEnabled,
      );
    } catch (error) {
      this.update({ error: String(error) });
    }
  }
  private async refreshTelemetry() {
    const epoch = this.epoch;
    if (Platform.OS !== "android") return;
    try {
      const native = await import("gassar-device-telemetry");
      const sample = await native.getDeviceTelemetry();
      if (!sample || epoch !== this.epoch) return;
      this.updateMetrics({
        memory: {
          available: sample.memory.usedBytes != null,
          usedBytes: sample.memory.usedBytes ?? undefined,
          totalBytes: sample.memory.totalBytes ?? undefined,
          swapUsedBytes: sample.memory.swapUsedBytes ?? undefined,
        },
        cpuUsage: sample.cpuUsage ?? undefined,
        temperatureC: sample.temperatureC ?? undefined,
        telemetrySource: "native-android",
      });
    } catch {
      /* The UI keeps unavailable measurements explicit. */
    }
  }
  private handleSocket(
    socket: Socket,
    token: string,
    dashboard: boolean,
    epoch: number,
  ) {
    if (this.sockets.size >= 16) {
      socket.end(
        httpResponse(429, { error: { message: "Too many connections" } }),
      );
      return;
    }
    this.sockets.add(socket);
    let bytes = new Uint8Array(0);
    let handled = false;
    let closed = false;
    const timer = setTimeout(() => {
      closed = true;
      socket.end(
        httpResponse(408, { error: { message: "Request header timeout" } }),
      );
    }, 15000);
    socket.on("close", () => {
      closed = true;
      clearTimeout(timer);
      this.sockets.delete(socket);
    });
    socket.on("error", () => {
      closed = true;
      clearTimeout(timer);
      this.sockets.delete(socket);
      socket.destroy();
    });
    socket.on("data", (chunk: string | Uint8Array) => {
      if (handled || closed) return;
      try {
        const next =
          typeof chunk === "string" ? new TextEncoder().encode(chunk) : chunk;
        if (bytes.length + next.length > this.settings.maxBodyBytes + 16384)
          throw new Error("Request body too large");
        const joined = new Uint8Array(bytes.length + next.length);
        joined.set(bytes);
        joined.set(next, bytes.length);
        bytes = joined;
        const request = parseHttpRequest(new TextDecoder().decode(bytes));
        if (!request) return;
        handled = true;
        clearTimeout(timer);
        bytes = new Uint8Array(0);
        void this.route(request, socket, token, dashboard, epoch).catch(
          (error) => {
            if (!closed)
              socket.end(
                httpResponse(400, {
                  error: {
                    message: String(error),
                    type: "invalid_request_error",
                  },
                }),
              );
          },
        );
      } catch (error) {
        handled = true;
        clearTimeout(timer);
        socket.end(httpResponse(400, { error: { message: String(error) } }));
      }
    });
  }
  private async route(
    request: HttpRequest,
    socket: Socket,
    token: string,
    dashboard: boolean,
    epoch: number,
  ) {
    const send = (status: number, body: unknown) =>
      socket.end(httpResponse(status, body));
    if (request.method === "OPTIONS") {
      send(200, { ok: true });
      return;
    }
    if (request.method === "GET" && request.path === "/") {
      socket.end(httpResponse(200, dashboardHtml(), true));
      return;
    }
    if (
      this.settings.requireAuth &&
      request.headers.authorization !== `Bearer ${token}`
    ) {
      send(401, { error: { message: "Invalid API token" } });
      return;
    }
    if (request.method === "GET" && request.path === "/server/status") {
      send(200, {
        ...this.state,
        token: undefined,
        model: localModelManager.getActiveModel()?.name,
      });
      return;
    }
    if (dashboard) {
      send(404, { error: { message: "Use the API port for inference" } });
      return;
    }
    if (
      request.method === "GET" &&
      ["/v1/models", "/api/tags", "/api/version"].includes(request.path)
    ) {
      const model = localModelManager.getActiveModel();
      send(
        200,
        request.path === "/api/version"
          ? { version: "gassar-1.0" }
          : request.path === "/api/tags"
            ? {
                models: model
                  ? [
                      {
                        name: model.name,
                        model: model.name,
                        size: model.size,
                        modified_at: new Date().toISOString(),
                      },
                    ]
                  : [],
              }
            : {
                object: "list",
                data: model
                  ? [
                      {
                        id: model.name,
                        object: "model",
                        owned_by: "gassar-local",
                      },
                    ]
                  : [],
              },
      );
      return;
    }
    if (this.state.status === "paused") {
      send(503, { error: { message: "Server paused" } });
      return;
    }
    if (
      request.method !== "POST" ||
      !["/v1/chat/completions", "/api/chat", "/api/generate"].includes(
        request.path,
      )
    ) {
      send(404, { error: { message: "Endpoint not found" } });
      return;
    }
    if (this.state.metrics.activeSessions || localModelManager.isGenerating()) {
      send(429, {
        error: { message: "Model busy; retry after current generation" },
      });
      return;
    }
    const body = JSON.parse(request.body);
    if (!body || typeof body !== "object") throw new Error("Invalid JSON body");
    if (
      body.tools ||
      body.images ||
      body.messages?.some((message: any) => message.images)
    )
      throw new Error(
        "هذه الواجهة تدعم النص فقط؛ الأدوات والصور غير مدعومة في الخادم حالياً.",
      );
    const activeModel = localModelManager.getActiveModel();
    if (
      body.model &&
      body.model !== activeModel?.name &&
      body.model !== activeModel?.id
    )
      throw new Error("Requested model is not the loaded model");
    const messages = body.messages || [{ role: "user", content: body.prompt }];
    if (
      !Array.isArray(messages) ||
      !messages.length ||
      messages.some(
        (message) => !["system", "user", "assistant"].includes(message.role),
      )
    )
      throw new Error("Invalid messages");
    const latest = messages.at(-1);
    if (latest.role !== "user")
      throw new Error("The last message must be user");
    const prompt = textContent(latest.content);
    const history = messages
      .slice(0, -1)
      .filter((message) => message.role !== "system")
      .map((message) => ({
        role: message.role,
        content: textContent(message.content),
      }));
    const system =
      body.system ||
      messages
        .filter((message) => message.role === "system")
        .map((message) => textContent(message.content))
        .join("\n");
    const maxTokens =
      body.max_tokens ??
      body.options?.num_predict ??
      this.settings.maxOutputTokens;
    const temperature =
      body.temperature ??
      body.options?.temperature ??
      this.settings.temperature;
    if (
      !Number.isInteger(maxTokens) ||
      maxTokens < 1 ||
      maxTokens > 4096 ||
      !Number.isFinite(temperature) ||
      temperature < 0 ||
      temperature > 2
    )
      throw new Error("Invalid generation parameters");
    const openai = request.path.startsWith("/v1");
    const stream = body.stream ?? !openai;
    if (typeof stream !== "boolean") throw new Error("stream must be boolean");
    const modelName = activeModel?.name || "gassar-local";
    const id = `chatcmpl-${Crypto.randomUUID()}`;
    const started = Date.now();
    let finished = false;
    const encode = (value: unknown) =>
      openai
        ? `data: ${JSON.stringify(value)}\n\n`
        : `${JSON.stringify(value)}\n`;
    this.ownsGeneration = true;
    this.updateMetrics({
      activeSessions: 1,
      totalRequests: this.state.metrics.totalRequests + 1,
    });
    if (stream)
      socket.write(
        `HTTP/1.1 200 OK\r\nContent-Type: ${openai ? "text/event-stream" : "application/x-ndjson"}; charset=utf-8\r\n${corsHeaders}Cache-Control: no-cache\r\nConnection: close\r\n\r\n`,
      );
    const timeout = setTimeout(() => {
      finished = true;
      void localModelManager.stopGeneration().catch(() => undefined);
      if (stream) socket.end(encode({ error: "Inference timeout" }));
      else send(504, { error: { message: "Inference timeout" } });
    }, this.settings.requestTimeoutMs);
    socket.on("close", () => {
      if (!finished && epoch === this.epoch) {
        finished = true;
        void localModelManager.stopGeneration().catch(() => undefined);
      }
    });
    let tokens: number | undefined;
    try {
      const text = await localModelManager.generateResponseWithModel(prompt, {
        history,
        systemInstructions: system,
        nPredict: maxTokens,
        temperature,
        onToken: (tokenText) => {
          if (!stream || finished || epoch !== this.epoch) return;
          const value = openai
            ? {
                id,
                object: "chat.completion.chunk",
                created: Math.floor(started / 1000),
                model: modelName,
                choices: [
                  {
                    index: 0,
                    delta: { content: tokenText },
                    finish_reason: null,
                  },
                ],
              }
            : request.path === "/api/generate"
              ? { model: modelName, response: tokenText, done: false }
              : {
                  model: modelName,
                  message: { role: "assistant", content: tokenText },
                  done: false,
                };
          socket.write(encode(value));
        },
        onStats: (stats) => {
          tokens = stats.tokens;
          if (epoch === this.epoch)
            this.updateMetrics({
              totalTokens: this.state.metrics.totalTokens + stats.tokens,
              tokensPerSecond: stats.tokensPerSecond,
            });
        },
      });
      if (finished || epoch !== this.epoch) return;
      finished = true;
      const duration = Date.now() - started;
      this.updateMetrics({ lastLatencyMs: duration });
      if (stream) {
        const last = openai
          ? {
              id,
              object: "chat.completion.chunk",
              model: modelName,
              choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
            }
          : {
              model: modelName,
              done: true,
              total_duration: duration * 1000000,
              eval_count: tokens,
            };
        socket.end(encode(last) + (openai ? "data: [DONE]\n\n" : ""));
      } else
        send(
          200,
          openai
            ? {
                id,
                object: "chat.completion",
                created: Math.floor(started / 1000),
                model: modelName,
                choices: [
                  {
                    index: 0,
                    message: { role: "assistant", content: text },
                    finish_reason: "stop",
                  },
                ],
              }
            : {
                model: modelName,
                created_at: new Date().toISOString(),
                ...(request.path === "/api/generate"
                  ? { response: text }
                  : { message: { role: "assistant", content: text } }),
                done: true,
                eval_count: tokens,
                total_duration: duration * 1000000,
              },
        );
    } catch (error) {
      if (!finished && epoch === this.epoch) {
        finished = true;
        if (stream) socket.end(encode({ error: String(error) }));
        else send(500, { error: { message: String(error) } });
      }
    } finally {
      clearTimeout(timeout);
      if (epoch === this.epoch) {
        this.ownsGeneration = false;
        this.updateMetrics({ activeSessions: 0 });
      }
    }
  }
}
function textContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (
    Array.isArray(content) &&
    content.every(
      (part) => part?.type === "text" && typeof part.text === "string",
    )
  )
    return content.map((part) => part.text).join("\n");
  throw new Error("Only text content is supported");
}
function dashboardHtml(): string {
  return `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Gassar.AI Dashboard</title><style>body{background:#101729;color:#edf2ff;font:16px system-ui;max-width:700px;margin:auto;padding:28px}main{border:1px solid #394a71;border-radius:24px;padding:24px}input,button{padding:12px;border-radius:12px;margin:4px;max-width:90%}button{background:#4285f4;color:white;border:0}pre{white-space:pre-wrap;direction:ltr;background:#17213b;padding:16px;border-radius:16px}</style><main><h1>Gassar.AI</h1><p>لوحة مراقبة الخادم المحلي · أدخل رمز API من التطبيق. لا تشارك الرمز خارج شبكتك الموثوقة.</p><input id="key" type="password" placeholder="API Key"><button id="connect">اتصال</button><pre id="stats">بانتظار الاتصال</pre></main><script>let key='';document.getElementById('connect').onclick=()=>{key=document.getElementById('key').value;load()};async function load(){try{let r=await fetch('/server/status',{headers:{Authorization:'Bearer '+key}});document.getElementById('stats').textContent=JSON.stringify(await r.json(),null,2)}catch(e){document.getElementById('stats').textContent='تعذر الاتصال'}}setInterval(()=>{if(key)load()},2000)</script></html>`;
}
export const localModelServer = new LocalModelServer();
