import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const read = (relative: string) => readFileSync(resolve(root, relative), "utf8");

describe("native voice service contract", () => {
  it("declares microphone foreground permission and a non-exported service", () => {
    const manifest = read("packages/gassar-device-telemetry/android/src/main/AndroidManifest.xml");
    expect(manifest).toContain("FOREGROUND_SERVICE_MICROPHONE");
    expect(manifest).toContain('android:name="com.gassar.device.telemetry.GassarVoiceService"');
    expect(manifest).toContain('android:foregroundServiceType="microphone"');
    expect(manifest).toContain('android:exported="false"');
  });

  it("owns audio focus and releases it when the service stops", () => {
    const service = read(
      "packages/gassar-device-telemetry/android/src/main/java/com/gassar/device/telemetry/GassarVoiceService.kt",
    );
    expect(service).toContain("requestAudioFocus");
    expect(service).toContain("abandonAudioFocus");
    expect(service).toContain("stopForeground(STOP_FOREGROUND_REMOVE)");
    expect(service).toContain("START_NOT_STICKY");
  });

  it("retains the legacy focus listener so API 24-25 can release the same request", () => {
    const service = read(
      "packages/gassar-device-telemetry/android/src/main/java/com/gassar/device/telemetry/GassarVoiceService.kt",
    );
    expect(service).toContain("legacyFocusListener");
    expect(service).toContain("legacyFocusListener = listener");
    expect(service).toContain("legacyFocusListener?.let { manager.abandonAudioFocus(it) }");
    expect(service).toContain("legacyFocusListener = null");
  });

  it("exposes explicit JS start/stop operations and requires a session id", () => {
    const api = read("packages/gassar-device-telemetry/src/index.ts");
    expect(api).toContain("startVoiceService");
    expect(api).toContain("stopVoiceService");
    expect(api).toContain("subscribeVoiceActions");
    expect(api).toContain("sessionId.trim()");
    expect(api).toContain("بناء Android جديد");
  });

  it("resolves native service starts with Unit instead of exposing ComponentName", () => {
    const module = read(
      "packages/gassar-device-telemetry/android/src/main/java/com/gassar/device/telemetry/GassarDeviceTelemetryModule.kt",
    );
    const update = module.slice(
      module.indexOf('AsyncFunction("updateServerService")'),
      module.indexOf('AsyncFunction("stopServerService")'),
    );
    const voice = module.slice(
      module.indexOf('AsyncFunction("startVoiceService")'),
      module.indexOf('AsyncFunction("stopVoiceService")'),
    );
    for (const definition of [update, voice]) {
      expect(definition).toContain("startForegroundService(intent)");
      expect(definition).toContain("startService(intent)");
      expect(definition.trimEnd()).toMatch(/\n\s*Unit\s*\n\s*}/);
    }
    expect(voice).toContain("Modules cannot serialize as a JavaScript result");
  });

  it("does not announce an active voice session when Android denies audio focus", () => {
    const service = read(
      "packages/gassar-device-telemetry/android/src/main/java/com/gassar/device/telemetry/GassarVoiceService.kt",
    );
    expect(service).toContain("private fun requestAudioFocus(): Boolean");
    expect(service).toContain("AudioManager.AUDIOFOCUS_REQUEST_GRANTED");
    expect(service).toContain('if (!requestAudioFocus())');
    expect(service).toContain('onAction?.invoke("audioFocusUnavailable")');
    const denied = service.indexOf('if (!requestAudioFocus())');
    const active = service.indexOf('active = true', denied);
    const started = service.indexOf('onAction?.invoke("started")', denied);
    expect(denied).toBeGreaterThanOrEqual(0);
    expect(active).toBeGreaterThan(denied);
    expect(started).toBeGreaterThan(active);
    const screen = read("app/voice/index.tsx");
    expect(screen).toContain("action !== 'audioFocusUnavailable'");
    expect(screen).toContain('if (action === \'audioFocusUnavailable\')');
    expect(screen).toContain('رفض Android طلب التركيز الصوتي');
  });

  it("reports every audio-focus loss so the screen can interrupt safely", () => {
    const service = read(
      "packages/gassar-device-telemetry/android/src/main/java/com/gassar/device/telemetry/GassarVoiceService.kt",
    );
    expect(service).toContain('change != AudioManager.AUDIOFOCUS_GAIN');
    const screen = read("app/voice/index.tsx");
    expect(screen).toContain("native.subscribeVoiceActions");
    expect(screen).toContain("action !== 'audioFocusLost'");
    expect(screen).toContain("autoResumeRef.current = false");
    expect(screen).toContain("liveVoiceEngineRef.current.end(sessionId)");
    expect(screen).toContain("liveSessionIdRef.current = null");
    expect(screen).toContain("finalTranscriptPendingRef.current = false");
  });

  it("starts the native service before recognition and stops it on screen cleanup", () => {
    const screen = read("app/voice/index.tsx");
    expect(screen).toContain("await startNativeVoiceSession(sessionId, isCurrent)");
    expect(screen).toContain("void stopNativeVoiceSession()");
    expect(screen).toContain("void stopNativeVoiceSession();\n    setVoiceState('idle')");
  });

  it("cleans up native service startup when the voice session is cancelled or startup fails", () => {
    const screen = read("app/voice/index.tsx");
    expect(screen).toContain("startNativeVoiceSession(sessionId, isCurrent)");
    expect(screen).toContain("if (!isCurrent()) {\n      // The user may cancel while Android is starting the foreground service.");
    expect(screen).toContain("await native.stopVoiceService();\n      return;");
    expect(screen).toContain("await stopNativeVoiceSession();\n      if (!isCurrent()) return;");
    expect(screen).toContain("const failedSessionId = liveSessionIdRef.current");
    expect(screen).toContain("finalTranscriptPendingRef.current = false;");
  });

  it("rolls back native service startup when the bridge rejects before marking it active", () => {
    const screen = read("app/voice/index.tsx");
    const start = screen.slice(screen.indexOf("const startNativeVoiceSession"), screen.indexOf("const stopNativeVoiceSession"));
    expect(start).toContain("catch (error)");
    expect(start).toContain("await native.stopVoiceService()");
    expect(start).toContain("throw error;");
  });

});
