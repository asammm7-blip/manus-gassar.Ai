import { requireNativeModule } from 'expo-modules-core';

export type DeviceTelemetry = {
  memory: { usedBytes: number; totalBytes: number; swapUsedBytes: number };
  cpuUsage: number;
  temperatureC: number | null;
};

let nativeModule: { getDeviceTelemetry: () => DeviceTelemetry } | null = null;

try {
  nativeModule = requireNativeModule<{ getDeviceTelemetry: () => DeviceTelemetry }>('GassarDeviceTelemetry');
} catch {
  nativeModule = null;
}

export function getDeviceTelemetry(): DeviceTelemetry | null {
  return nativeModule?.getDeviceTelemetry() ?? null;
}
