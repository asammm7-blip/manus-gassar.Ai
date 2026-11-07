package com.gassar.device.telemetry

import android.app.*
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.os.*
import android.provider.Settings
import android.view.Gravity
import android.view.WindowManager
import android.widget.TextView

class GassarServerService : Service() {
  companion object {
    const val CHANNEL = "gassar-server-service-v1"
    const val ID = 7419
    var onAction: ((String) -> Unit)? = null
    var active = false
  }
  private var wakeLock: PowerManager.WakeLock? = null
  private var overlay: TextView? = null
  private var paused = false
  private var url = ""
  private var overlayEnabled = false

  override fun onBind(intent: Intent?) = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val action = intent?.action ?: "update"
    if (action == "stop") {
      onAction?.invoke("stop")
      stopSelf()
      return START_NOT_STICKY
    }
    if (action == "pause" || action == "resume") {
      paused = action == "pause"
      onAction?.invoke(action)
    } else {
      paused = intent?.getBooleanExtra("paused", false) ?: false
      url = intent?.getStringExtra("url") ?: url
      overlayEnabled = intent?.getBooleanExtra("overlay", false) ?: false
    }
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26) {
      manager.createNotificationChannel(NotificationChannel(CHANNEL, "خادم Gassar.AI المحلي", NotificationManager.IMPORTANCE_HIGH).apply {
        description = "حالة الخادم وأزرار التحكم أثناء استخدام تطبيقات أخرى"
        setSound(null, null)
        enableVibration(false)
        lockscreenVisibility = Notification.VISIBILITY_PRIVATE
      })
    }
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    } ?: Intent()
    val content = PendingIntent.getActivity(this, 0, launch, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else Notification.Builder(this)
    val notification = builder.setSmallIcon(android.R.drawable.stat_notify_sync)
      .setContentTitle(if (paused) "خادم Gassar.AI متوقف مؤقتاً" else "خادم Gassar.AI يعمل")
      .setContentText(url).setContentIntent(content).setOngoing(true).setOnlyAlertOnce(true)
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .addAction(Notification.Action.Builder(null, if (paused) "استئناف" else "إيقاف مؤقت", control(if (paused) "resume" else "pause", 1)).build())
      .addAction(Notification.Action.Builder(null, "إيقاف الخادم", control("stop", 2)).build())
      .build()
    if (Build.VERSION.SDK_INT >= 34) startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE)
    else startForeground(ID, notification)
    active = true
    if (wakeLock == null) {
      wakeLock = (getSystemService(POWER_SERVICE) as PowerManager).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Gassar:LocalServer").apply {
        setReferenceCounted(false)
        acquire()
      }
    }
    updateOverlay(content)
    return START_NOT_STICKY
  }

  private fun control(action: String, code: Int): PendingIntent = PendingIntent.getService(this, code,
    Intent(this, GassarServerService::class.java).setAction(action), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

  private fun updateOverlay(content: PendingIntent) {
    if (!overlayEnabled || !Settings.canDrawOverlays(this)) { removeOverlay(); return }
    try {
      if (overlay == null) {
        val pill = TextView(this).apply {
          textSize = 12f
          setTextColor(Color.WHITE)
          setPadding(18, 12, 18, 12)
          background = GradientDrawable().apply { setColor(Color.rgb(35, 74, 140)); cornerRadius = 28f }
          contentDescription = "حالة خادم Gassar.AI، اضغط لفتح التطبيق"
          setOnClickListener { content.send() }
        }
        @Suppress("DEPRECATION")
        val windowType = if (Build.VERSION.SDK_INT >= 26) WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY else WindowManager.LayoutParams.TYPE_PHONE
        val params = WindowManager.LayoutParams(WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
          windowType, WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT).apply {
          gravity = Gravity.TOP or Gravity.END
          x = 12
          y = 120
        }
        (getSystemService(WINDOW_SERVICE) as WindowManager).addView(pill, params)
        overlay = pill
      }
      overlay?.text = if (paused) "Gassar · متوقف مؤقتاً" else "Gassar · الخادم يعمل"
    } catch (_: Exception) { removeOverlay() }
  }

  private fun removeOverlay() {
    overlay?.let { try { (getSystemService(WINDOW_SERVICE) as WindowManager).removeView(it) } catch (_: Exception) {} }
    overlay = null
  }

  override fun onDestroy() {
    active = false
    removeOverlay()
    if (wakeLock?.isHeld == true) wakeLock?.release()
    wakeLock = null
    stopForeground(STOP_FOREGROUND_REMOVE)
    onAction?.invoke("stop")
    super.onDestroy()
  }
}
