package com.studyspace.app

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build

object PushState {
    private const val PREFS_NAME = "studyspace_push_prefs"
    private const val KEY_FCM_TOKEN = "fcm_token"

    const val CHANNEL_ID = "task_connect_alerts"
    const val CHANNEL_MESSAGES = "tc_messages"
    const val CHANNEL_TASKS = "tc_tasks"
    const val CHANNEL_TASK_UPDATES = "tc_task_updates"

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

    fun resolveChannelId(type: String?, category: String?, explicitChannel: String?): String {
        val ch = explicitChannel?.trim().orEmpty()
        if (ch == CHANNEL_MESSAGES || ch == CHANNEL_TASKS || ch == CHANNEL_TASK_UPDATES || ch == CHANNEL_ID) {
            return ch
        }
        return when {
            type == "new_message" || category == "new_message" -> CHANNEL_MESSAGES
            type == "task_assigned" || type == "task_shared" || category == "new_task" -> CHANNEL_TASKS
            type?.startsWith("task_") == true || category == "task_update" -> CHANNEL_TASK_UPDATES
            else -> CHANNEL_ID
        }
    }

    fun ensureNotificationChannel(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager =
                context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            val audioAttrs = AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()

            val specs = listOf(
                Triple(
                    CHANNEL_MESSAGES,
                    "New Messages",
                    "Real-time chat notifications from connected friends"
                ),
                Triple(
                    CHANNEL_TASKS,
                    "New Tasks",
                    "Notifications when a connected friend assigns or shares a task"
                ),
                Triple(
                    CHANNEL_TASK_UPDATES,
                    "Task Updates",
                    "Status and detail updates on shared or assigned tasks"
                ),
                Triple(
                    CHANNEL_ID,
                    "Task Connect Alerts",
                    "Connection requests and general Task Connect alerts"
                )
            )

            for ((id, name, desc) in specs) {
                if (manager.getNotificationChannel(id) == null) {
                    val channel = NotificationChannel(id, name, NotificationManager.IMPORTANCE_HIGH).apply {
                        description = desc
                        enableVibration(true)
                        enableLights(true)
                        setSound(soundUri, audioAttrs)
                        lockscreenVisibility = Notification.VISIBILITY_PRIVATE
                    }
                    manager.createNotificationChannel(channel)
                }
            }
        }
    }
}
