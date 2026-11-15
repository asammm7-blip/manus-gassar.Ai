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

interface GassarNative {
  addListener(
    event: "onServerAction",
    listener: (event: { action: string }) => void,
  ): { remove(): void };
  getDeviceTelemetry(): Promise<DeviceTelemetry>;
  canDrawOverlays(): boolean;
  isNotificationChannelEnabled(): boolean;
  isServerServiceActive(): boolean;
  updateServerService(
    url: string,
    paused: boolean,
    overlay: boolean,
  ): Promise<void>;
  stopServerService(): Promise<void>;
}
const native = requireOptionalNativeModule<GassarNative>(
  "GassarDeviceTelemetry",
);
export const hasNativeServerService = () => native != null;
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
  if (!native)
    throw new Error(
      "تحتاج خدمة الخادم إلى بناء Android جديد عبر EAS/Prebuild.",
    );
  await native.updateServerService(url, paused, overlay);
  const deadline = Date.now() + 2_000;
  while (!native.isServerServiceActive() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  if (!native.isServerServiceActive()) throw new Error("لم تؤكد خدمة Android الأصلية بدء الخادم.");
}
export async function stopServerService(): Promise<void> {
  if (!native) return;
  await native.stopServerService();
  const deadline = Date.now() + 2_000;
  while (native.isServerServiceActive() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}
export function subscribeServerActions(
  listener: (event: { action: string }) => void,
): () => void {
  const subscription = native?.addListener("onServerAction", listener);
  return () => subscription?.remove();
}
