package com.gassar.device.telemetry

import android.app.ActivityManager
import android.app.NotificationManager
import android.content.Intent
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.Locale

class GassarDeviceTelemetryModule : Module() {
  private var previousCpuTotal = 0L
  private var previousCpuIdle = 0L
  override fun definition() = ModuleDefinition {
    Name("GassarDeviceTelemetry")
    Events("onServerAction", "onVoiceAction")
    OnCreate {
      GassarServerService.onAction = { action -> sendEvent("onServerAction", mapOf("action" to action)) }
      GassarVoiceService.onAction = { action -> sendEvent("onVoiceAction", mapOf("action" to action)) }
    }
    OnDestroy {
      GassarServerService.onAction = null
      GassarVoiceService.onAction = null
    }
    Function("canDrawOverlays") { appContext.reactContext?.let { Settings.canDrawOverlays(it) } ?: false }
    Function("isNotificationChannelEnabled") {
      val manager = appContext.reactContext?.getSystemService(NotificationManager::class.java)
      manager?.areNotificationsEnabled() == true && (Build.VERSION.SDK_INT < 26 || manager.getNotificationChannel(GassarServerService.CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE)
    }
    Function("isServerServiceActive") { GassarServerService.active }
    AsyncFunction("updateServerService") { url: String, paused: Boolean, overlay: Boolean ->
      val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
      val intent = Intent(context, GassarServerService::class.java).putExtra("url", url).putExtra("paused", paused).putExtra("overlay", overlay)
      if (Build.VERSION.SDK_INT >= 26 && !GassarServerService.active) context.startForegroundService(intent) else context.startService(intent)
      Unit
    }
    AsyncFunction("stopServerService") {
      appContext.reactContext?.let { it.stopService(Intent(it, GassarServerService::class.java)) }
    }
    Function("isVoiceServiceActive") { GassarVoiceService.active }
    AsyncFunction("startVoiceService") { sessionId: String ->
      val context = appContext.reactContext ?: throw IllegalStateException("Android context unavailable")
      val intent = Intent(context, GassarVoiceService::class.java)
        .putExtra(GassarVoiceService.EXTRA_SESSION_ID, sessionId)
      if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
      // startService/startForegroundService return ComponentName, which Expo
      // Modules cannot serialize as a JavaScript result. Resolve with Unit.
      Unit
    }
    AsyncFunction("stopVoiceService") {
      appContext.reactContext?.let { context ->
        context.startService(Intent(context, GassarVoiceService::class.java).setAction(GassarVoiceService.ACTION_STOP))
      }
    }
    AsyncFunction("getDeviceTelemetry") {
      val manager = appContext.reactContext?.getSystemService(ActivityManager::class.java)
      val info = ActivityManager.MemoryInfo()
      manager?.getMemoryInfo(info)
      mapOf(
        "memory" to mapOf("usedBytes" to if (manager != null) (info.totalMem - info.availMem).coerceAtLeast(0L) else null,
          "totalBytes" to if (manager != null) info.totalMem else null, "swapUsedBytes" to readSwap()),
        "cpuUsage" to readCpuUsage(), "temperatureC" to readTemperature()
      )
    }
  }

  private fun readSwap(): Long? = try {
    val values = File("/proc/meminfo").readLines().filter { it.startsWith("SwapTotal:") || it.startsWith("SwapFree:") }.associate { line ->
      val parts = line.trim().split(Regex("\\s+"))
      parts[0].removeSuffix(":") to (parts[1].toLong() * 1024L)
    }
    if (values.size < 2) null else (values.getValue("SwapTotal") - values.getValue("SwapFree")).coerceAtLeast(0L)
  } catch (_: Exception) { null }

  private fun readCpuUsage(): Double? = try {
    val line = File("/proc/stat").useLines { it.firstOrNull { line -> line.startsWith("cpu ") } }
    val values = line?.trim()?.split(Regex("\\s+"))?.drop(1)?.mapNotNull { it.toLongOrNull() }
    if (values == null || values.size < 4) null else {
      val idle = values[3] + (values.getOrNull(4) ?: 0L)
      val total = values.take(8).sum()
      val hadPrevious = previousCpuTotal > 0L
      val deltaTotal = total - previousCpuTotal
      val deltaIdle = idle - previousCpuIdle
      previousCpuTotal = total
      previousCpuIdle = idle
      if (!hadPrevious || deltaTotal <= 0) null else ((deltaTotal - deltaIdle).toDouble() / deltaTotal).coerceIn(0.0, 1.0)
    }
  } catch (_: Exception) { null }

  private fun readTemperature(): Double? = try {
    File("/sys/class/thermal").listFiles { file -> file.name.startsWith("thermal_zone") }?.mapNotNull { zone ->
      try {
        val type = File(zone, "type").readText().trim().lowercase(Locale.US)
        val raw = File(zone, "temp").readText().trim().toDoubleOrNull() ?: return@mapNotNull null
        val celsius = if (raw > 200.0) raw / 1000.0 else raw
        if ((type.contains("cpu") || type.contains("soc")) && celsius in 1.0..150.0) celsius else null
      } catch (_: Exception) { null }
    }?.maxOrNull()
  } catch (_: Exception) { null }
}
