package com.studyspace.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.os.Build

object PushState {
    private const val PREFS_NAME = "studyspace_push_prefs"
    private const val KEY_FCM_TOKEN = "fcm_token"

    const val CHANNEL_ID = "task_connect_alerts"
    const val ACTION_FCM_TOKEN_UPDATED = "com.studyspace.app.FCM_TOKEN_UPDATED"
    const val EXTRA_TOKEN = "token"

    @Volatile
    var isAppInForeground: Boolean = false

    @Volatile
    var activeConversationId: String? = null

    fun saveToken(context: Context, token: String?) {
        val clean = token?.trim().orEmpty()
        if (clean.isEmpty()) return
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_FCM_TOKEN, clean)
            .apply()
    }

    fun getSavedToken(context: Context): String? {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_FCM_TOKEN, null)
    }

    fun ensureNotificationChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager =
                context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            if (manager.getNotificationChannel(CHANNEL_ID) == null) {
                val channel = NotificationChannel(
                    CHANNEL_ID,
                    "Task Connect Messages & Alerts",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "Real-time notifications for messages, tasks, and friend requests"
                    enableVibration(true)
                    enableLights(true)
                    lockscreenVisibility = Notification.VISIBILITY_PRIVATE
                }
                manager.createNotificationChannel(channel)
            }
        }
    }
}
