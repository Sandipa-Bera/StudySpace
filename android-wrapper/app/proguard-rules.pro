# Keep JavascriptInterface methods from obfuscation in release APKs
-keepclassmembers class com.studyspace.app.MainActivity$AndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
