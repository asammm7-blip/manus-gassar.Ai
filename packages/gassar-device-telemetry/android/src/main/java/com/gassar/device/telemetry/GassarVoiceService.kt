package com.gassar.device.telemetry

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.Build
import android.os.IBinder

/**
 * Keeps the user-started voice conversation session alive while the app is
 * backgrounded. This service owns lifecycle/notification state only; audio
 * capture and speech recognition remain in the approved STT module.
 */
class GassarVoiceService : Service() {
  companion object {
    const val CHANNEL = "gassar-voice-conversation-v1"
    const val ID = 7420
    const val ACTION_STOP = "com.gassar.device.telemetry.STOP_VOICE"
    const val EXTRA_SESSION_ID = "sessionId"
    var active = false
    var onAction: ((String) -> Unit)? = null
  }

  private var sessionId = ""
  private var audioManager: AudioManager? = null
  private var focusRequest: AudioFocusRequest? = null
  private var legacyFocusListener: AudioManager.OnAudioFocusChangeListener? = null

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent?.action == ACTION_STOP) {
      stopVoiceService()
      return START_NOT_STICKY
    }

    sessionId = intent?.getStringExtra(EXTRA_SESSION_ID).orEmpty()
    createChannel()
    val notification = buildNotification()
    if (Build.VERSION.SDK_INT >= 29) {
      startForeground(ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
    } else {
      startForeground(ID, notification)
    }
    if (!requestAudioFocus()) {
      active = false
      onAction?.invoke("audioFocusUnavailable")
      abandonAudioFocus()
      stopForeground(STOP_FOREGROUND_REMOVE)
      stopSelf()
      return START_NOT_STICKY
    }
    active = true
    onAction?.invoke("started")
    return START_NOT_STICKY
  }

  private fun createChannel() {
    if (Build.VERSION.SDK_INT < 26) return
    val manager = getSystemService(NotificationManager::class.java)
    manager.createNotificationChannel(
      NotificationChannel(
        CHANNEL,
        "محادثة Gassar.AI الصوتية",
        NotificationManager.IMPORTANCE_LOW,
      ).apply {
        description = "جلسة محادثة صوتية بدأها المستخدم"
        setSound(null, null)
        enableVibration(false)
        lockscreenVisibility = Notification.VISIBILITY_PRIVATE
      },
    )
  }

  private fun buildNotification(): Notification {
    val launch = packageManager.getLaunchIntentForPackage(packageName)?.apply {
      addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
    } ?: Intent()
    val content = PendingIntent.getActivity(
      this,
      0,
      launch,
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val stop = PendingIntent.getService(
      this,
      1,
      Intent(this, GassarVoiceService::class.java).setAction(ACTION_STOP),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val builder = if (Build.VERSION.SDK_INT >= 26) {
      Notification.Builder(this, CHANNEL)
    } else {
      Notification.Builder(this)
    }
    return builder
      .setSmallIcon(android.R.drawable.stat_sys_headset)
      .setContentTitle("Gassar.AI يستمع للمحادثة الصوتية")
      .setContentText(if (sessionId.isBlank()) "جلسة صوتية نشطة" else "الجلسة: $sessionId")
      .setContentIntent(content)
      .setOngoing(true)
      .setOnlyAlertOnce(true)
      .setVisibility(Notification.VISIBILITY_PRIVATE)
      .addAction(Notification.Action.Builder(null, "إيقاف المحادثة", stop).build())
      .build()
  }

  private fun requestAudioFocus(): Boolean {
    val manager = getSystemService(AUDIO_SERVICE) as AudioManager
    audioManager = manager
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
      .build()
    return if (Build.VERSION.SDK_INT >= 26) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE)
        .setAudioAttributes(attributes)
        .setAcceptsDelayedFocusGain(false)
        .setOnAudioFocusChangeListener { change ->
          if (change != AudioManager.AUDIOFOCUS_GAIN) onAction?.invoke("audioFocusLost")
        }
        .build()
      focusRequest = request
      manager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    } else {
      val listener = AudioManager.OnAudioFocusChangeListener { change ->
        if (change != AudioManager.AUDIOFOCUS_GAIN) onAction?.invoke("audioFocusLost")
      }
      legacyFocusListener = listener
      @Suppress("DEPRECATION")
      manager.requestAudioFocus(
        listener,
        AudioManager.STREAM_VOICE_CALL,
        AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE,
      ) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
    }
  }

  private fun abandonAudioFocus() {
    val manager = audioManager ?: return
    if (Build.VERSION.SDK_INT >= 26) {
      focusRequest?.let { manager.abandonAudioFocusRequest(it) }
    } else {
      @Suppress("DEPRECATION")
      legacyFocusListener?.let { manager.abandonAudioFocus(it) }
    }
    focusRequest = null
    legacyFocusListener = null
    audioManager = null
  }

  private fun stopVoiceService() {
    onAction?.invoke("stopped")
    active = false
    abandonAudioFocus()
    stopForeground(STOP_FOREGROUND_REMOVE)
    stopSelf()
  }

  override fun onDestroy() {
    active = false
    abandonAudioFocus()
    onAction?.invoke("destroyed")
    super.onDestroy()
  }
}
