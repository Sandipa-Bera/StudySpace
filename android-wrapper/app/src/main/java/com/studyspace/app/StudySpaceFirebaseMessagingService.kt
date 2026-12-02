package com.studyspace.app

import android.Manifest
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class StudySpaceFirebaseMessagingService : FirebaseMessagingService() {

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        PushState.saveToken(applicationContext, token)

        // Notify MainActivity if running so it immediately syncs the refreshed token to Supabase
        val intent = Intent(PushState.ACTION_FCM_TOKEN_UPDATED).apply {
            setPackage(packageName)
            putExtra(PushState.EXTRA_TOKEN, token)
        }
        sendBroadcast(intent)
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        super.onMessageReceived(remoteMessage)
        PushState.ensureNotificationChannel(applicationContext)

        val data = remoteMessage.data
        val conversationId = data["conversationId"].orEmpty()

        // Avoid annoying duplicate OS alert if the user is actively looking at this exact chat
        if (PushState.isAppInForeground &&
            conversationId.isNotEmpty() &&
            PushState.activeConversationId == conversationId
        ) {
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val granted = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
            if (!granted) return
        }

        val title = data["title"]
            ?: remoteMessage.notification?.title
            ?: "StudySpace Task Connect"
        val body = data["body"]
            ?: remoteMessage.notification?.body
            ?: "You have a new notification."

        val route = sanitizeRoute(
            data["route"] ?: if (conversationId.isNotEmpty()) {
                "/task-connect?tab=messenger&id=$conversationId"
            } else {
                "/task-connect?tab=notifications"
            }
        )

        val notificationIdKey = data["notificationId"] ?: "${conversationId}_${System.currentTimeMillis()}"
        val tapIntent = Intent(this, MainActivity::class.java).apply {
            action = "OPEN_TASK_CONNECT"
            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra("route", route)
            putExtra("conversationId", conversationId)
            putExtra("notificationId", notificationIdKey)
        }

        val requestCode = notificationIdKey.hashCode()
        val pendingIntent = PendingIntent.getActivity(
            this,
            requestCode,
            tapIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val publicLockScreenNotification = NotificationCompat.Builder(this, PushState.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("StudySpace")
            .setContentText("New message received")
            .setAutoCancel(true)
            .build()

        val notification = NotificationCompat.Builder(this, PushState.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setWhen(if (remoteMessage.sentTime > 0L) remoteMessage.sentTime else System.currentTimeMillis())
            .setShowWhen(true)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setPublicVersion(publicLockScreenNotification)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()

        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        manager.notify(requestCode, notification)
    }

    private fun sanitizeRoute(raw: String): String {
        val trimmed = raw.trim()
        return if (trimmed.startsWith("/task-connect")) trimmed else "/task-connect"
    }
}
