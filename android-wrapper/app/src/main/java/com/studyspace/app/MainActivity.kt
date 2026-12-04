package com.studyspace.app

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.MediaStore
import android.util.Base64
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import com.google.firebase.messaging.FirebaseMessaging
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private var pageLoaded = false
    private var pendingRoute: String? = null

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            fetchAndSyncFcmToken()
        }
    }

    private val tokenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            val refreshed = intent?.getStringExtra(PushState.EXTRA_TOKEN)
            if (!refreshed.isNullOrBlank()) {
                PushState.saveToken(this@MainActivity, refreshed)
                dispatchTokenToWeb(refreshed)
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        PushState.ensureNotificationChannel(this)
        pendingRoute = extractNotificationRoute(intent)

        webView = WebView(this)
        setContentView(webView)

        configureWebView()
        registerBackNavigation()

        val initialUrl = buildInitialUrl(pendingRoute)
        webView.loadUrl(initialUrl)

        requestAndroidNotificationPermissionIfNeeded()
        fetchAndSyncFcmToken()
    }

    override fun onStart() {
        super.onStart()
        val filter = IntentFilter(PushState.ACTION_FCM_TOKEN_UPDATED)
        ContextCompat.registerReceiver(
            this,
            tokenReceiver,
            filter,
            ContextCompat.RECEIVER_NOT_EXPORTED
        )
    }

    override fun onResume() {
        super.onResume()
        PushState.isAppInForeground = true
        CookieManager.getInstance().flush()
    }

    override fun onPause() {
        PushState.isAppInForeground = false
        CookieManager.getInstance().flush()
        super.onPause()
    }

    override fun onStop() {
        try {
            unregisterReceiver(tokenReceiver)
        } catch (_: IllegalArgumentException) {
        }
        super.onStop()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val tappedRoute = extractNotificationRoute(intent)
        if (tappedRoute != null) {
            if (pageLoaded) {
                dispatchNotificationTapToWeb(tappedRoute)
            } else {
                pendingRoute = tappedRoute
            }
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun configureWebView() {
        val settings = webView.settings
        settings.javaScriptEnabled = true
        settings.domStorageEnabled = true
        settings.databaseEnabled = true
        settings.cacheMode = WebSettings.LOAD_DEFAULT
        settings.mediaPlaybackRequiresUserGesture = false
        settings.useWideViewPort = true
        settings.loadWithOverviewMode = true

        val cookieManager = CookieManager.getInstance()
        cookieManager.setAcceptCookie(true)
        cookieManager.setAcceptThirdPartyCookies(webView, true)

        webView.addJavascriptInterface(AndroidBridge(), "AndroidBridge")
        webView.webChromeClient = WebChromeClient()

        val appHost = Uri.parse(BuildConfig.APP_BASE_URL).host

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView?,
                request: WebResourceRequest?
            ): Boolean {
                val url = request?.url ?: return false
                val scheme = url.scheme?.lowercase()
                if (scheme != "http" && scheme != "https") {
                    return true
                }
                if (url.host == appHost) {
                    return false
                }
                // Keep auth / external links in device browser when outside StudySpace origin
                startActivity(Intent(Intent.ACTION_VIEW, url))
                return true
            }

            override fun onPageFinished(view: WebView?, url: String?) {
                super.onPageFinished(view, url)
                pageLoaded = true
                PushState.getSavedToken(this@MainActivity)?.let { dispatchTokenToWeb(it) }
                pendingRoute?.let { route ->
                    pendingRoute = null
                    dispatchNotificationTapToWeb(route)
                }
            }
        }
    }

    private fun registerBackNavigation() {
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (webView.canGoBack()) {
                    webView.goBack()
                } else {
                    finish()
                }
            }
        })
    }

    private fun buildInitialUrl(route: String?): String {
        val base = BuildConfig.APP_BASE_URL.trimEnd('/')
        return if (!route.isNullOrBlank()) "$base$route" else base
    }

    private fun extractNotificationRoute(intent: Intent?): String? {
        val extras = intent?.extras ?: return null
        val explicitRoute = extras.getString("route")?.trim()
        if (!explicitRoute.isNullOrBlank() && explicitRoute.startsWith("/task-connect")) {
            return explicitRoute
        }
        val convId = extras.getString("conversationId")?.trim()
        if (!convId.isNullOrBlank()) {
            return "/task-connect?tab=messenger&id=$convId"
        }
        val entityType = extras.getString("entityType")?.trim()
        val entityId = extras.getString("entityId")?.trim()
        val notifType = extras.getString("type")?.trim()
        if (entityType == "conversation" && !entityId.isNullOrBlank()) {
            return "/task-connect?tab=messenger&id=$entityId"
        }
        if (entityType == "assignment") {
            val targetTab = if (notifType == "task_assigned" || notifType == "task_updated") {
                "assigned_to_me"
            } else {
                "assigned_by_me"
            }
            return if (!entityId.isNullOrBlank()) {
                "/task-connect?tab=$targetTab&id=$entityId"
            } else {
                "/task-connect?tab=$targetTab"
            }
        }
        if (entityType == "task") {
            return if (!entityId.isNullOrBlank()) {
                "/task-connect?tab=shared_tasks&section=shared_with_me&id=$entityId"
            } else {
                "/task-connect?tab=shared_tasks&section=shared_with_me"
            }
        }
        if (entityType == "connection") {
            return "/task-connect?tab=connections"
        }
        return null
    }

    private fun requestAndroidNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            val status = ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            )
            if (status != PackageManager.PERMISSION_GRANTED) {
                notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
    }

    private fun fetchAndSyncFcmToken() {
        FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
            if (!task.isSuccessful) return@addOnCompleteListener
            val token = task.result ?: return@addOnCompleteListener
            PushState.saveToken(this, token)
            if (pageLoaded) {
                dispatchTokenToWeb(token)
            }
        }
    }

    private fun dispatchTokenToWeb(token: String) {
        val quoted = JSONObject.quote(token)
        webView.post {
            webView.evaluateJavascript(
                "window.__onAndroidFcmToken && window.__onAndroidFcmToken($quoted);",
                null
            )
        }
    }

    private fun dispatchNotificationTapToWeb(route: String) {
        val quoted = JSONObject.quote(route)
        webView.post {
            webView.evaluateJavascript(
                "window.__onAndroidNotificationTap && window.__onAndroidNotificationTap($quoted);",
                null
            )
        }
    }

    inner class AndroidBridge {
        @JavascriptInterface
        fun getFcmToken(): String? {
            return PushState.getSavedToken(this@MainActivity)
        }

        @JavascriptInterface
        fun requestNotificationPermission() {
            runOnUiThread {
                requestAndroidNotificationPermissionIfNeeded()
                fetchAndSyncFcmToken()
            }
        }

        @JavascriptInterface
        fun getNotificationPermissionStatus(): String {
            return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                val granted = ContextCompat.checkSelfPermission(
                    this@MainActivity,
                    Manifest.permission.POST_NOTIFICATIONS
                ) == PackageManager.PERMISSION_GRANTED
                if (granted) "granted" else "denied"
            } else {
                "granted"
            }
        }

        @JavascriptInterface
        fun consumePendingNotificationRoute(): String? {
            val route = pendingRoute
            pendingRoute = null
            return route
        }

        @JavascriptInterface
        fun setActiveConversationId(conversationId: String?) {
            PushState.activeConversationId = conversationId?.takeIf { it.isNotBlank() }
        }

        @JavascriptInterface
        fun shareImages(dataUrlsJson: String, title: String?): Boolean {
            return try {
                val arr = JSONArray(dataUrlsJson)
                if (arr.length() == 0) return false

                val shareDir = File(cacheDir, "shared_letters")
                if (!shareDir.exists()) {
                    shareDir.mkdirs()
                } else {
                    val cutoff = System.currentTimeMillis() - 30 * 60 * 1000L
                    shareDir.listFiles()?.forEach { old ->
                        if (old.lastModified() < cutoff) {
                            old.delete()
                        }
                    }
                }

                val uris = ArrayList<Uri>()
                val stamp = System.currentTimeMillis()
                for (i in 0 until arr.length()) {
                    val raw = arr.optString(i, "")
                    if (raw.isBlank()) continue
                    val base64Part = if (raw.contains(",")) raw.substringAfter(",") else raw
                    val bytes = Base64.decode(base64Part, Base64.DEFAULT)
                    val outFile = File(shareDir, "letter_${stamp}_page_${i + 1}.png")
                    FileOutputStream(outFile).use { fos ->
                        fos.write(bytes)
                        fos.flush()
                    }
                    val contentUri = FileProvider.getUriForFile(
                        this@MainActivity,
                        "${BuildConfig.APPLICATION_ID}.fileprovider",
                        outFile
                    )
                    uris.add(contentUri)
                }

                if (uris.isEmpty()) return false

                runOnUiThread {
                    val safeTitle = title?.takeIf { it.isNotBlank() } ?: "Letter to a Friend"
                    val shareIntent = if (uris.size == 1) {
                        Intent(Intent.ACTION_SEND).apply {
                            type = "image/png"
                            putExtra(Intent.EXTRA_STREAM, uris[0])
                            putExtra(Intent.EXTRA_SUBJECT, safeTitle)
                        }
                    } else {
                        Intent(Intent.ACTION_SEND_MULTIPLE).apply {
                            type = "image/png"
                            putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
                            putExtra(Intent.EXTRA_SUBJECT, safeTitle)
                        }
                    }

                    val clip = ClipData.newUri(contentResolver, safeTitle, uris[0])
                    for (i in 1 until uris.size) {
                        clip.addItem(ClipData.Item(uris[i]))
                    }
                    shareIntent.clipData = clip
                    shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)

                    val chooser = Intent.createChooser(shareIntent, "Share Letter to a Friend")
                    chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    startActivity(chooser)
                }
                true
            } catch (_: Exception) {
                false
            }
        }

        @JavascriptInterface
        fun saveImageToDevice(dataUrl: String, fileName: String?): Boolean {
            return try {
                val base64Part = if (dataUrl.contains(",")) dataUrl.substringAfter(",") else dataUrl
                val bytes = Base64.decode(base64Part, Base64.DEFAULT)
                val safeName = (fileName?.takeIf { it.isNotBlank() } ?: "studyspace-letter.png")
                    .replace(Regex("[^a-zA-Z0-9._-]"), "_")

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    val values = ContentValues().apply {
                        put(MediaStore.Images.Media.DISPLAY_NAME, safeName)
                        put(MediaStore.Images.Media.MIME_TYPE, "image/png")
                        put(
                            MediaStore.Images.Media.RELATIVE_PATH,
                            "${Environment.DIRECTORY_PICTURES}/StudySpace"
                        )
                        put(MediaStore.Images.Media.IS_PENDING, 1)
                    }
                    val resolver = contentResolver
                    val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
                        ?: return false
                    resolver.openOutputStream(uri)?.use { out ->
                        out.write(bytes)
                        out.flush()
                    } ?: return false
                    values.clear()
                    values.put(MediaStore.Images.Media.IS_PENDING, 0)
                    resolver.update(uri, values, null, null)
                    true
                } else {
                    false
                }
            } catch (_: Exception) {
                false
            }
        }
    }
}
