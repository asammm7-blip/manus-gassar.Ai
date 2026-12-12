export const DEFAULT_LOCAL_SERVER_PORT = 11434;
export const LOCAL_SERVER_SETTINGS_KEY = "gassar_local_server_settings";
export type LocalServerSettings = {
  port: number;
  dashboardPort: number;
  bindHost: "127.0.0.1" | "0.0.0.0";
  requireAuth: boolean;
  overlayEnabled: boolean;
  maxBodyBytes: number;
  requestTimeoutMs: number;
  maxOutputTokens: number;
  maxRequestsPerMinute: number;
  temperature: number;
};
export const DEFAULT_SERVER_SETTINGS: LocalServerSettings = {
  port: DEFAULT_LOCAL_SERVER_PORT,
  dashboardPort: 8080,
  bindHost: "127.0.0.1",
  requireAuth: true,
  overlayEnabled: false,
  maxBodyBytes: 16 * 1024 * 1024,
  requestTimeoutMs: 180000,
  maxOutputTokens: 1024,
  maxRequestsPerMinute: 60,
  temperature: 0.7,
};
export function validateServerSettings(
  input: Partial<LocalServerSettings>,
): LocalServerSettings {
  const value = { ...DEFAULT_SERVER_SETTINGS, ...input };
  for (const port of [value.port, value.dashboardPort]) {
    if (!Number.isInteger(port) || port < 1024 || port > 65535)
      throw new Error("المنافذ يجب أن تكون أرقاماً صحيحة بين 1024 و65535.");
  }
  if (value.port === value.dashboardPort)
    throw new Error("منفذ لوحة التحكم يجب أن يختلف عن منفذ API.");
  if (!["127.0.0.1", "0.0.0.0"].includes(value.bindHost))
    throw new Error("عنوان الاستماع غير صالح.");
  if (
    typeof value.requireAuth !== "boolean" ||
    typeof value.overlayEnabled !== "boolean"
  )
    throw new Error("قيمة خيارات الخادم غير صالحة.");
  if (!value.requireAuth && value.bindHost === "0.0.0.0")
    throw new Error("مصادقة API إلزامية عند إتاحة الخادم عبر الشبكة المحلية.");
  if (
    !Number.isInteger(value.maxBodyBytes) ||
    value.maxBodyBytes < 1024 ||
    value.maxBodyBytes > 32 * 1024 * 1024
  )
    throw new Error("حجم الطلب يجب أن يكون بين 1 KB و32 MB.");
  if (
    !Number.isInteger(value.requestTimeoutMs) ||
    value.requestTimeoutMs < 10000 ||
    value.requestTimeoutMs > 600000
  )
    throw new Error("مهلة الطلب بين 10 و600 ثانية.");
  if (
    !Number.isInteger(value.maxOutputTokens) ||
    value.maxOutputTokens < 1 ||
    value.maxOutputTokens > 4096
  )
    throw new Error("الحد الأقصى للرموز بين 1 و4096.");
  if (
    !Number.isInteger(value.maxRequestsPerMinute) ||
    value.maxRequestsPerMinute < 1 ||
    value.maxRequestsPerMinute > 600
  )
    throw new Error("حد الطلبات بين 1 و600 طلب في الدقيقة.");
  if (
    !Number.isFinite(value.temperature) ||
    value.temperature < 0 ||
    value.temperature > 2
  )
    throw new Error("حرارة التوليد بين 0 و2.");
  return value;
}
