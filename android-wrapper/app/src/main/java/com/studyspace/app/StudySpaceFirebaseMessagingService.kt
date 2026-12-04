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
        val notifType = data["type"].orEmpty()
        val notifCategory = data["category"].orEmpty()
        val entityType = data["entityType"].orEmpty()
        val entityId = data["entityId"].orEmpty()

        // Avoid duplicate OS alert if the user is actively viewing this exact conversation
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

        val fallbackRoute = when {
            conversationId.isNotEmpty() || entityType == "conversation" ->
                "/task-connect?tab=messenger&id=${conversationId.ifEmpty { entityId }}"
            entityType == "assignment" ->
                if (notifType == "task_assigned" || notifType == "task_updated") {
                    "/task-connect?tab=assigned_to_me&id=$entityId"
                } else {
                    "/task-connect?tab=assigned_by_me&id=$entityId"
                }
            entityType == "task" || notifType == "task_shared" ->
                "/task-connect?tab=shared_tasks&section=shared_with_me&id=$entityId"
            entityType == "connection" ->
                "/task-connect?tab=connections"
            else -> "/task-connect?tab=notifications"
        }

        val route = sanitizeRoute(data["route"] ?: fallbackRoute)
        val channelId = PushState.resolveChannelId(notifType, notifCategory, data["channelId"])

        val notificationIdKey = data["notificationId"] ?: "${notifType}_${entityId}_${System.currentTimeMillis()}"
        val tapIntent = Intent(this, MainActivity::class.java).apply {
            action = "OPEN_TASK_CONNECT"
            addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            putExtra("route", route)
            putExtra("type", notifType)
            putExtra("entityType", entityType)
            putExtra("entityId", entityId)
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

        val (androidCategory, publicSummary) = when {
            channelId == PushState.CHANNEL_MESSAGES ->
                NotificationCompat.CATEGORY_MESSAGE to "New message received"
            channelId == PushState.CHANNEL_TASKS ->
                NotificationCompat.CATEGORY_REMINDER to "New task received"
            channelId == PushState.CHANNEL_TASK_UPDATES ->
                NotificationCompat.CATEGORY_REMINDER to "Task update"
            else ->
                NotificationCompat.CATEGORY_SOCIAL to "New Task Connect activity"
        }

        val publicLockScreenNotification = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("StudySpace")
            .setContentText(publicSummary)
            .setAutoCancel(true)
            .build()

        val notification = NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(androidCategory)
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
