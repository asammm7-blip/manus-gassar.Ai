import { AppState, Platform } from "react-native";
import * as Network from "expo-network";
import * as Crypto from "expo-crypto";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as FileSystem from "expo-file-system/legacy";
import { localModelManager } from "@/lib/local-model-manager";
import {
  parseHttpRequest,
  httpResponse,
  getCorsHeaders,
  type HttpRequest,
} from "@/lib/local-server-protocol";
import {
  DEFAULT_SERVER_SETTINGS,
  LOCAL_SERVER_SETTINGS_KEY,
  validateServerSettings,
  type LocalServerSettings,
} from "@/lib/local-server-settings";
import type { GgufContentPart } from "@/src/ml/gguf-runtime";
import { extractDocumentText } from "@/lib/document-extractor";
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
  sampledAt?: number;
  telemetryStale: boolean;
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
  write(data: string): boolean | void;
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
  telemetryStale: true,
});

type IncomingMessage = {
  role: "system" | "user" | "assistant";
  content: string | Array<Record<string, any>>;
};

function textContent(content: string | Array<Record<string, any>>): string {
  if (typeof content === "string") return content;
  return content
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text)
    .join("\n");
}

function isValidMessageContent(
  content: unknown,
): content is string | Array<Record<string, any>> {
  if (typeof content === "string") return content.trim().length > 0;
  if (!Array.isArray(content) || content.length === 0) return false;
  return content.every((part) => {
    if (!part || typeof part !== "object" || typeof part.type !== "string") return false;
    if (part.type === "text") return typeof part.text === "string" && part.text.trim().length > 0;
    if (part.type === "image_url") return typeof part.image_url?.url === "string" && part.image_url.url.length > 0;
    if (part.type === "input_audio") return typeof part.input_audio?.url === "string" || typeof part.input_audio?.data === "string";
    if (["file", "document", "input_file"].includes(part.type)) {
      const file = part.file || part.document || part.input_file || part;
      return typeof file.file_data === "string" || typeof file.data === "string" || typeof file.url === "string";
    }
    return false;
  });
}

function dataUrlParts(url: string): { mimeType: string; base64: string } | null {
  const match = url.match(/^data:([a-z0-9!#$&^_.+\/-]+);base64,([a-z0-9+/=\s]+)$/i);
  return match ? { mimeType: match[1].toLowerCase(), base64: match[2].replace(/\s/g, "") } : null;
}

function normalizeFileUri(uri: string): string | null {
  try {
    const decoded = decodeURIComponent(uri);
    if (!/^file:\/\/\//i.test(decoded) || decoded.includes("\\") || decoded.includes("\0")) return null;
    const path = decoded.slice("file://".length);
    if (!path.startsWith("/")) return null;
    const segments: string[] = [];
    for (const segment of path.split("/")) {
      if (!segment || segment === ".") continue;
      if (segment === "..") {
        if (!segments.length) return null;
        segments.pop();
      } else {
        segments.push(segment);
      }
    }
    return `file:///${segments.join("/")}`;
  } catch {
    return null;
  }
}

function isWithinAppStorage(uri: string, roots: Array<string | null>): boolean {
  const target = normalizeFileUri(uri);
  if (!target) return false;
  return roots.some((root) => {
    if (!root) return false;
    const normalizedRoot = normalizeFileUri(root);
    return Boolean(normalizedRoot && target.startsWith(`${normalizedRoot.replace(/\/$/, "")}/`));
  });
}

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
  private telemetryInFlight: Promise<void> | null = null;
  private starting: Promise<LocalServerState> | null = null;
  private requestTimestamps: number[] = [];
  private nativeStopping: Promise<void> = Promise.resolve();
  private epoch = 0;
  private generationSequence = 0;
  private generationLease: { id: number; socket: Socket; cancelled: boolean } | null = null;
  private inferenceSocket: Socket | null = null;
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
  private reserveGeneration(socket: Socket): number | null {
    if (this.generationLease || this.state.metrics.activeSessions > 0 || localModelManager.isGenerating()) return null;
    const id = ++this.generationSequence;
    this.generationLease = { id, socket, cancelled: false };
    this.inferenceSocket = socket;
    return id;
  }
  private releaseGeneration(id: number): void {
    if (this.generationLease?.id !== id) return;
    this.generationLease = null;
    this.inferenceSocket = null;
    this.updateMetrics({ activeSessions: 0 });
  }
  private releaseGenerationForSocket(socket: Socket): void {
    const lease = this.generationLease;
    if (lease?.socket === socket) this.releaseGeneration(lease.id);
  }
  private cancelGeneration(id: number): void {
    const lease = this.generationLease;
    if (!lease || lease.id !== id) return;
    lease.cancelled = true;
    void localModelManager.stopGeneration().catch(() => undefined);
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
      const advertisedHost = settings.bindHost === "0.0.0.0" ? host : "127.0.0.1";
      const url = `http://${advertisedHost}:${settings.port}`;
      if (Platform.OS === "android") {
        const native = await import("gassar-device-telemetry");
        await native.updateServerService(url, false, settings.overlayEnabled);
        if (epoch !== this.epoch) throw new Error("تم إلغاء تشغيل الخادم.");
      }
      this.update({
        status: "running",
        host: advertisedHost,
        token,
        url,
        dashboardUrl: `http://${advertisedHost}:${settings.dashboardPort}`,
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
    if (this.generationLease) {
      this.cancelGeneration(this.generationLease.id);
    }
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
    if (Platform.OS === "android") {
      const pendingStart = this.starting;
      this.nativeStopping = this.nativeStopping
        .then(async () => {
          await pendingStart?.then(() => undefined, () => undefined);
          const native = await import("gassar-device-telemetry");
          await native.stopServerService();
        })
        .catch(() => undefined);
    }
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
      if (this.generationLease) {
        this.cancelGeneration(this.generationLease.id);
      }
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
    if (this.telemetryInFlight) return this.telemetryInFlight;
    const epoch = this.epoch;
    if (Platform.OS !== "android") return;
    this.telemetryInFlight = (async () => {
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
          sampledAt: Date.now(),
          telemetryStale: false,
        });
      } catch {
        if (epoch === this.epoch) this.updateMetrics({ telemetryStale: true });
      } finally {
        this.telemetryInFlight = null;
      }
    })();
    return this.telemetryInFlight;
  }
  private async materializeContent(
    content: string | Array<Record<string, any>>,
    createdPaths: string[] = [],
  ): Promise<string | GgufContentPart[]> {
    if (typeof content === "string") return content;
    const result: GgufContentPart[] = [];
    const root = FileSystem.cacheDirectory || FileSystem.documentDirectory;
    if (!root) throw new Error("تخزين الملفات المؤقتة غير متاح على الجهاز.");
    const mediaRoot = `${root}gassar-server-media/`;
    for (const part of content) {
      if (part.type === "text" && typeof part.text === "string") {
        result.push({ type: "text", text: part.text });
        continue;
      }
      const isAudio = part.type === "input_audio";
      const isDocument = part.type === "file" || part.type === "document" || part.type === "input_file";
      if (isDocument) {
        const file = part.file || part.document || part.input_file || {};
        const source = file.file_data || file.url || file.data || part.file_data || part.url;
        const name = file.filename || file.name || part.filename || "مستند";
        const mimeType = file.mime_type || file.mimeType || part.mime_type || "application/octet-stream";
        if (typeof source !== "string") throw new Error("يجب إرسال الملف كـ Data URL أو مسار file:// محلي.");
        let encoded = dataUrlParts(source);
        if (!encoded && /^file:\/\//i.test(source)) {
          if (!isWithinAppStorage(source, [FileSystem.cacheDirectory, FileSystem.documentDirectory]))
            throw new Error("يُسمح بالوصول فقط إلى الملفات داخل مساحة تخزين التطبيق.");
          const info = await FileSystem.getInfoAsync(source);
          if (!info.exists || info.isDirectory || !Number.isFinite(info.size))
            throw new Error("تعذر التحقق من الملف المحلي.");
          if (info.size > 20 * 1024 * 1024) throw new Error("المستند أكبر من الحد المحلي 20 MB.");
          const base64 = await FileSystem.readAsStringAsync(source, { encoding: FileSystem.EncodingType.Base64 });
          encoded = { mimeType, base64 };
        }
        if (!encoded) throw new Error("الخادم المحلي لا يجلب مستندات من الإنترنت؛ أرسل Data URL أو ملفًا محليًا.");
        const estimatedBytes = Math.floor(encoded.base64.length * 0.75);
        if (estimatedBytes > 20 * 1024 * 1024) throw new Error("المستند أكبر من الحد المحلي 20 MB.");
        const text = await extractDocumentText({ name, mimeType: encoded.mimeType === "application/octet-stream" ? mimeType : encoded.mimeType, base64: encoded.base64 });
        result.push({ type: "text", text: `[محتوى المستند: ${name}]\n${text}` });
        continue;
      }
      const source = isAudio ? (part.input_audio?.url || (part.input_audio?.data ? `data:audio/${part.input_audio.format};base64,${part.input_audio.data}` : "")) : part.image_url?.url;
      if ((!isAudio && part.type !== "image_url") || typeof source !== "string") {
        throw new Error("نوع جزء المرفق غير مدعوم في الخادم المحلي.");
      }
      const encoded = dataUrlParts(source);
      if (encoded) {
        const estimatedBytes = Math.floor(encoded.base64.length * 0.75);
        if (estimatedBytes > 12 * 1024 * 1024) throw new Error("الوسيط أكبر من الحد المحلي 12 MB.");
        await FileSystem.makeDirectoryAsync(mediaRoot, { intermediates: true });
        const extension = encoded.mimeType.split("/")[1].replace(/[^a-z0-9]/gi, "") || "bin";
        const path = `${mediaRoot}${Crypto.randomUUID()}.${extension}`;
        createdPaths.push(path);
        await FileSystem.writeAsStringAsync(path, encoded.base64, {
          encoding: FileSystem.EncodingType.Base64,
        });
        if (isAudio) result.push({ type: "input_audio", input_audio: { format: part.input_audio.format, url: `file://${path}` } });
        else result.push({ type: "image_url", image_url: { url: `file://${path}` } });
        continue;
      }
      if (/^file:\/\//i.test(source)) {
        if (!isWithinAppStorage(source, [FileSystem.cacheDirectory, FileSystem.documentDirectory]))
          throw new Error("يُسمح بالوصول فقط إلى الملفات داخل مساحة تخزين التطبيق.");
        const info = await FileSystem.getInfoAsync(source);
        if (!info.exists || info.isDirectory || !Number.isFinite(info.size))
          throw new Error("تعذر التحقق من الوسيط المحلي.");
        if (info.size > 12 * 1024 * 1024) throw new Error("الوسيط أكبر من الحد المحلي 12 MB.");
        if (isAudio) result.push({ type: "input_audio", input_audio: { format: part.input_audio.format, url: source } });
        else result.push({ type: "image_url", image_url: { url: source } });
        continue;
      }
      throw new Error("الخادم المحلي لا يجلب وسائط من الإنترنت؛ أرسل Data URL أو ملفًا محليًا.");
    }
    return result.length ? result : "";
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
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    let scannedHeaderBytes = 0;
    let separatorMatch = 0;
    let headerByteLength: number | null = null;
    let expectedRequestBytes: number | null = null;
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
        if (totalBytes + next.length > this.settings.maxBodyBytes + 16388)
          throw new Error("Request body too large");
        const previousTotal = totalBytes;
        totalBytes += next.length;
        chunks.push(next);
        const combine = (length: number) => {
          const result = new Uint8Array(length);
          let offset = 0;
          for (const part of chunks) {
            if (offset >= length) break;
            const count = Math.min(part.length, length - offset);
            result.set(part.subarray(0, count), offset);
            offset += count;
          }
          return result;
        };
        if (headerByteLength === null) {
          const delimiter = [13, 10, 13, 10];
          for (let index = 0; index < next.length; index++) {
            const value = next[index];
            scannedHeaderBytes++;
            if (value === delimiter[separatorMatch]) separatorMatch++;
            else separatorMatch = value === delimiter[0] ? 1 : 0;
            if (separatorMatch === delimiter.length) {
              headerByteLength = previousTotal + index + 1;
              break;
            }
            if (scannedHeaderBytes > 16388) throw new Error("Request headers too large");
          }
        }
        if (headerByteLength === null) return;
        if (expectedRequestBytes === null) {
          const header = new TextDecoder().decode(combine(headerByteLength));
          const partial = parseHttpRequest(header, this.settings.maxBodyBytes);
          if (partial) expectedRequestBytes = headerByteLength;
          else {
            const separator = header.indexOf("\r\n\r\n");
            const contentLengthLine = header
              .slice(0, separator)
              .split("\r\n")
              .slice(1)
              .find((line) => line.slice(0, line.indexOf(":")).trim().toLowerCase() === "content-length");
            const bodyLength = contentLengthLine
              ? Number(contentLengthLine.slice(contentLengthLine.indexOf(":") + 1).trim())
              : 0;
            expectedRequestBytes = headerByteLength + bodyLength;
          }
        }
        if (totalBytes < expectedRequestBytes) return;
        const request = parseHttpRequest(
          new TextDecoder().decode(combine(expectedRequestBytes)),
          this.settings.maxBodyBytes,
        );
        if (!request) throw new Error("Incomplete HTTP request body");
        handled = true;
        clearTimeout(timer);
        chunks.length = 0;
        void this.route(request, socket, token, dashboard, epoch).catch(
          (error) => {
            this.releaseGenerationForSocket(socket);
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
        chunks.length = 0;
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
    let clientDisconnected = false;
    socket.on("close", () => {
      clientDisconnected = true;
    });
    const origin = request.headers.origin;
    const send = (status: number, body: unknown) =>
      socket.end(httpResponse(status, body, false, origin));
    if (request.method === "OPTIONS") {
      send(200, { ok: true });
      return;
    }
    if (request.method === "GET" && request.path === "/") {
      socket.end(httpResponse(200, dashboardHtml(), true, origin));
      return;
    }
    if (
      this.settings.requireAuth &&
      request.headers.authorization !== `Bearer ${token}`
    ) {
      send(401, { error: { message: "Invalid API token" } });
      return;
    }
    const now = Date.now();
    this.requestTimestamps = this.requestTimestamps.filter((timestamp) => now - timestamp < 60_000);
    if (this.requestTimestamps.length >= this.settings.maxRequestsPerMinute) {
      send(429, { error: { message: "Rate limit exceeded" } });
      return;
    }
    this.requestTimestamps.push(now);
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
    const generationId = this.reserveGeneration(socket);
    if (generationId === null) {
      send(429, {
        error: { message: "Model busy; retry after current generation" },
      });
      return;
    }
    const body = JSON.parse(request.body);
    if (!body || typeof body !== "object") throw new Error("Invalid JSON body");
    const activeModel = localModelManager.getActiveModel();
    if (
      body.model &&
      body.model !== activeModel?.name &&
      body.model !== activeModel?.id
    )
      throw new Error("Requested model is not the loaded model");
    const requestedTools = Array.isArray(body.tools) ? body.tools : undefined;
    if (requestedTools?.length && activeModel?.capabilities?.tools === false)
      throw new Error("النموذج المحلي الحالي لا يعلن دعم الأدوات.");
    if (body.messages == null && (typeof body.prompt !== "string" || !body.prompt.trim()))
      throw new Error("messages or a non-empty prompt is required");
    const messages = (body.messages || [{ role: "user", content: body.prompt }]) as IncomingMessage[];
    if (
      !Array.isArray(messages) ||
      !messages.length ||
      messages.length > 64 ||
      messages.some(
        (message) =>
          !message ||
          !["system", "user", "assistant"].includes(message.role) ||
          !isValidMessageContent(message.content),
      )
    )
      throw new Error("Invalid messages");
    const latest = messages.at(-1);
    if (!latest) throw new Error("At least one message is required");
    if (latest.role !== "user")
      throw new Error("The last message must be user");
    let latestContent: string | Array<Record<string, any>> = latest.content;
    if (Array.isArray(body.images) && body.images.length) {
      const existing = typeof latestContent === "string"
        ? [{ type: "text", text: latestContent }]
        : latestContent;
      latestContent = [
        ...existing,
        ...body.images.map((image: unknown) => ({
          type: "image_url",
          image_url: {
            url: typeof image === "string" && image.startsWith("data:")
              ? image
              : `data:image/jpeg;base64,${String(image)}`,
          },
        })),
      ];
    }
    const hasImages = messages.some((message) => Array.isArray(message.content) && message.content.some((part) => part.type === "image_url")) || Array.isArray(body.images) && body.images.length > 0;
    if (hasImages && (!activeModel?.capabilities?.vision || !activeModel.multimodalProjector)) {
      throw new Error("النموذج الحالي لا يملك Projector Vision مفعلاً. اربط ملف mmproj بنموذج Vision أولاً.");
    }
    const hasAudio = messages.some((message) => Array.isArray(message.content) && message.content.some((part) => part.type === "input_audio"));
    if (hasAudio && (!activeModel?.capabilities?.audioInput || !activeModel.multimodalProjector)) {
      throw new Error("النموذج الحالي لا يعلن دعم الصوت المدخل مع Projector فعّال.");
    }
    const prompt = textContent(latestContent);
    const createdMediaPaths: string[] = [];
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
    const openai = request.path.startsWith("/v1");
    const stream = body.stream ?? !openai;
    let history: { role: "user" | "assistant"; content: string | GgufContentPart[] }[];
    let userContent: string | GgufContentPart[];
    try {
      history = [];
      for (const message of messages.slice(0, -1)) {
        if (message.role === "system") continue;
        history.push({
          role: message.role,
          content: await this.materializeContent(message.content, createdMediaPaths),
        });
      }
      userContent = await this.materializeContent(latestContent, createdMediaPaths);
      if (clientDisconnected || epoch !== this.epoch || this.state.status !== "running") {
        await Promise.all(createdMediaPaths.map((path) => FileSystem.deleteAsync(path, { idempotent: true }).catch(() => undefined)));
        this.releaseGeneration(generationId);
        return;
      }
      if (
        !Number.isInteger(maxTokens) ||
        maxTokens < 1 ||
        maxTokens > 4096 ||
        !Number.isFinite(temperature) ||
        temperature < 0 ||
        temperature > 2
      )
        throw new Error("Invalid generation parameters");
      if (typeof stream !== "boolean") throw new Error("stream must be boolean");
    } catch (error) {
      await Promise.all(createdMediaPaths.map((path) => FileSystem.deleteAsync(path, { idempotent: true }).catch(() => undefined)));
      this.releaseGeneration(generationId);
      throw error;
    }
    const modelName = activeModel?.name || "gassar-local";
    const id = `chatcmpl-${Crypto.randomUUID()}`;
    const started = Date.now();
    let finished = false;
    const encode = (value: unknown) =>
      openai
        ? `data: ${JSON.stringify(value)}\n\n`
        : `${JSON.stringify(value)}\n`;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
    this.updateMetrics({
      activeSessions: 1,
      totalRequests: this.state.metrics.totalRequests + 1,
    });
    if (stream)
      socket.write(
        `HTTP/1.1 200 OK\r\nContent-Type: ${openai ? "text/event-stream" : "application/x-ndjson"}; charset=utf-8\r\n${getCorsHeaders(origin)}Cache-Control: no-cache\r\nConnection: close\r\n\r\n`,
      );
    timeout = setTimeout(() => {
      finished = true;
      this.cancelGeneration(generationId);
      if (stream) socket.end(encode({ error: "Inference timeout" }));
      else send(504, { error: { message: "Inference timeout" } });
    }, this.settings.requestTimeoutMs);
    socket.on("close", () => {
      if (!finished && epoch === this.epoch) {
        finished = true;
        this.cancelGeneration(generationId);
      }
    });
    let tokens: number | undefined;
    let toolCalls: Array<{ type: "function"; function: { name: string; arguments: string }; id?: string }> = [];
      const text = await localModelManager.generateResponseWithModel(prompt, {
        history,
        userContent,
        systemInstructions: system,
        nPredict: maxTokens,
        temperature,
        topK: body.top_k ?? body.options?.top_k,
        topP: body.top_p ?? body.options?.top_p,
        minP: body.min_p ?? body.options?.min_p,
        typicalP: body.typical_p ?? body.options?.typical_p,
        xtcThreshold: body.xtc_threshold ?? body.options?.xtc_threshold,
        xtcProbability: body.xtc_probability ?? body.options?.xtc_probability,
        penaltyRepeat: body.repeat_penalty ?? body.options?.repeat_penalty,
        penaltyLastN: body.repeat_last_n ?? body.options?.repeat_last_n,
        tools: requestedTools,
        parallelToolCalls: typeof (body.parallel_tool_calls ?? body.options?.parallel_tool_calls) === "boolean"
          ? (body.parallel_tool_calls ?? body.options?.parallel_tool_calls)
          : undefined,
        chatTemplate: typeof body.chat_template === "string" ? body.chat_template : undefined,
        chatTemplateKwargs: body.chat_template_kwargs && typeof body.chat_template_kwargs === "object" && !Array.isArray(body.chat_template_kwargs)
          ? body.chat_template_kwargs
          : undefined,
        forcePureContent: typeof (body.force_pure_content ?? body.options?.force_pure_content) === "boolean"
          ? (body.force_pure_content ?? body.options?.force_pure_content)
          : undefined,
        enableThinking: typeof (body.enable_thinking ?? body.options?.enable_thinking) === "boolean"
          ? (body.enable_thinking ?? body.options?.enable_thinking)
          : undefined,
        onToolCalls: (calls) => { toolCalls = calls; },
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
          if (socket.write(encode(value)) === false) {
            finished = true;
            this.cancelGeneration(generationId);
            socket.end();
          }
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
              choices: [{ index: 0, delta: toolCalls.length ? { tool_calls: toolCalls } : {}, finish_reason: toolCalls.length ? "tool_calls" : "stop" }],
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
                    message: { role: "assistant", content: toolCalls.length ? null : text, ...(toolCalls.length ? { tool_calls: toolCalls } : {}) },
                    finish_reason: toolCalls.length ? "tool_calls" : "stop",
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
      if (timeout) clearTimeout(timeout);
      await Promise.all(createdMediaPaths.map((path) => FileSystem.deleteAsync(path, { idempotent: true }).catch(() => undefined)));
      this.releaseGeneration(generationId);
    }
  }
}
function dashboardHtml(): string {
  return `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Gassar.AI Dashboard</title><style>body{background:#101729;color:#edf2ff;font:16px system-ui;max-width:700px;margin:auto;padding:28px}main{border:1px solid #394a71;border-radius:24px;padding:24px}input,button{padding:12px;border-radius:12px;margin:4px;max-width:90%}button{background:#4285f4;color:white;border:0}pre{white-space:pre-wrap;direction:ltr;background:#17213b;padding:16px;border-radius:16px}</style><main><h1>Gassar.AI</h1><p>لوحة مراقبة الخادم المحلي · أدخل رمز API من التطبيق. لا تشارك الرمز خارج شبكتك الموثوقة.</p><input id="key" type="password" placeholder="API Key"><button id="connect">اتصال</button><pre id="stats">بانتظار الاتصال</pre></main><script>let key='';document.getElementById('connect').onclick=()=>{key=document.getElementById('key').value;load()};async function load(){try{let r=await fetch('/server/status',{headers:{Authorization:'Bearer '+key}});document.getElementById('stats').textContent=JSON.stringify(await r.json(),null,2)}catch(e){document.getElementById('stats').textContent='تعذر الاتصال'}}setInterval(()=>{if(key)load()},2000)</script></html>`;
}
export const localModelServer = new LocalModelServer();
