import { requireOptionalNativeModule } from "expo-modules-core";

export type DeviceTelemetry = {
  memory: {
    usedBytes: number | null;
    totalBytes: number | null;
    swapUsedBytes: number | null;
  };
  cpuUsage: number | null;
  temperatureC: number | null;
};

type NativeSubscription = { remove(): void };

interface GassarNative {
  addListener(
    event: "onServerAction" | "onVoiceAction",
    listener: (event: { action: string }) => void,
  ): NativeSubscription;
  getDeviceTelemetry(): Promise<DeviceTelemetry>;
  canDrawOverlays(): boolean;
  isNotificationChannelEnabled(): boolean;
  isServerServiceActive(): boolean;
  updateServerService(url: string, paused: boolean, overlay: boolean): Promise<void>;
  stopServerService(): Promise<void>;
  isVoiceServiceActive(): boolean;
  startVoiceService(sessionId: string): Promise<void>;
  stopVoiceService(): Promise<void>;
}

const native = requireOptionalNativeModule<GassarNative>("GassarDeviceTelemetry");

export const hasNativeServerService = () => native != null;
export const hasNativeVoiceService = () => native != null;
export const getDeviceTelemetry = async (): Promise<DeviceTelemetry | null> =>
  native ? native.getDeviceTelemetry() : null;
export const canDrawOverlays = () => native?.canDrawOverlays() ?? false;
export const isNotificationChannelEnabled = () =>
  native?.isNotificationChannelEnabled() ?? false;
export const isServerServiceActive = () => native?.isServerServiceActive() ?? false;

export async function updateServerService(
  url: string,
  paused: boolean,
  overlay: boolean,
): Promise<void> {
  if (!native) {
    throw new Error("تحتاج خدمة الخادم إلى بناء Android جديد عبر EAS/Prebuild.");
  }
  await native.updateServerService(url, paused, overlay);
  const deadline = Date.now() + 2_000;
  while (!native.isServerServiceActive() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!native.isServerServiceActive()) {
    throw new Error("لم تؤكد خدمة Android الأصلية بدء الخادم.");
  }
}

export async function stopServerService(): Promise<void> {
  if (!native) return;
  await native.stopServerService();
  const deadline = Date.now() + 2_000;
  while (native.isServerServiceActive() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export const isVoiceServiceActive = () => native?.isVoiceServiceActive() ?? false;

export async function startVoiceService(sessionId: string): Promise<void> {
  if (!native) {
    throw new Error("تحتاج المحادثة الصوتية الخلفية إلى بناء Android جديد عبر EAS/Prebuild.");
  }
  if (!sessionId.trim()) throw new Error("معرّف جلسة الصوت مطلوب.");
  await native.startVoiceService(sessionId);
  const deadline = Date.now() + 2_000;
  while (!native.isVoiceServiceActive() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!native.isVoiceServiceActive()) {
    throw new Error("لم تؤكد خدمة Android الأصلية بدء جلسة الصوت.");
  }
}

export async function stopVoiceService(): Promise<void> {
  if (!native) return;
  await native.stopVoiceService();
  const deadline = Date.now() + 2_000;
  while (native.isVoiceServiceActive() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

export function subscribeServerActions(
  listener: (event: { action: string }) => void,
): () => void {
  const subscription = native?.addListener("onServerAction", listener);
  return () => subscription?.remove();
}

export function subscribeVoiceActions(
  listener: (event: { action: string }) => void,
): () => void {
  const subscription = native?.addListener("onVoiceAction", listener);
  return () => subscription?.remove();
}
