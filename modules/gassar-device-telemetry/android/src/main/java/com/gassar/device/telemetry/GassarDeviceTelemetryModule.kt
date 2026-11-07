package com.gassar.device.telemetry

import android.app.ActivityManager
import android.os.Debug
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.RandomAccessFile
import java.util.Locale

class GassarDeviceTelemetryModule : Module() {
  private var previousCpuTotal = 0L
  private var previousCpuIdle = 0L

  override fun definition() = ModuleDefinition {
    Name("GassarDeviceTelemetry")

    Function("getDeviceTelemetry") {
      val memoryManager = appContext.reactContext?.getSystemService(ActivityManager::class.java)
      val memoryInfo = ActivityManager.MemoryInfo()
      memoryManager?.getMemoryInfo(memoryInfo)
      val totalMemory = memoryInfo.totalMem
      val availableMemory = memoryInfo.availMem
      val usedMemory = (totalMemory - availableMemory).coerceAtLeast(0L)
      val swap = readSwap()
      val cpu = readCpuUsage()
      val temperature = readTemperature()

      mapOf(
        "memory" to mapOf(
          "usedBytes" to usedMemory,
          "totalBytes" to totalMemory,
          "swapUsedBytes" to swap,
        ),
        "cpuUsage" to cpu,
        "temperatureC" to temperature,
      )
    }
  }

  private fun readSwap(): Long {
    return try {
      val values = File("/proc/meminfo").readLines()
        .filter { it.startsWith("SwapTotal:") || it.startsWith("SwapFree:") }
        .associate { line ->
          val parts = line.trim().split(Regex("\\s+"))
          parts[0].removeSuffix(":") to (parts.getOrNull(1)?.toLongOrNull() ?: 0L) * 1024L
        }
      ((values["SwapTotal"] ?: 0L) - (values["SwapFree"] ?: 0L)).coerceAtLeast(0L)
    } catch (_: Exception) {
      0L
    }
  }

  private fun readCpuUsage(): Double {
    return try {
      val line = File("/proc/stat").useLines { lines -> lines.firstOrNull { it.startsWith("cpu ") } } ?: return 0.0
      val values = line.trim().split(Regex("\\s+")).drop(1).mapNotNull { it.toLongOrNull() }
      if (values.size < 4) return 0.0
      val idle = values[3] + (values.getOrNull(4) ?: 0L)
      val total = values.sum()
      val deltaTotal = total - previousCpuTotal
      val deltaIdle = idle - previousCpuIdle
      previousCpuTotal = total
      previousCpuIdle = idle
      if (deltaTotal <= 0L) 0.0 else ((deltaTotal - deltaIdle).toDouble() / deltaTotal.toDouble()).coerceIn(0.0, 1.0)
    } catch (_: Exception) {
      0.0
    }
  }

  private fun readTemperature(): Double? {
    return try {
      val thermalRoot = File("/sys/class/thermal")
      val candidates = thermalRoot.listFiles { file -> file.name.startsWith("thermal_zone") } ?: return null
      candidates.mapNotNull { zone ->
        val type = File(zone, "type").takeIf { it.exists() }?.readText()?.trim()?.lowercase(Locale.US) ?: ""
        val raw = File(zone, "temp").takeIf { it.exists() }?.readText()?.trim()?.toDoubleOrNull() ?: return@mapNotNull null
        if (raw <= 0.0) return@mapNotNull null
        val celsius = if (raw > 200.0) raw / 1000.0 else raw
        if (type.contains("cpu") || type.contains("soc") || type.contains("skin") || type.contains("battery")) celsius else null
      }.maxOrNull()?.let { String.format(Locale.US, "%.1f", it).toDouble() }
    } catch (_: Exception) {
      null
    }
  }
}
