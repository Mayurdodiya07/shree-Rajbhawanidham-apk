package com.rajbhavani.rajbhavani_student

import android.os.Bundle
import android.view.WindowManager
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

/**
 * Screen protection (FLAG_SECURE) blocks screenshots, screen recording and screen sharing / casting
 * (they show black) and hides the app preview in the recent-apps list.
 *
 * TODO (do this LAST, before the real release): it is switched OFF for now so screenshots can be
 * shared while testing. To enable it, uncomment the setFlags line in onCreate below.
 * Dart can also switch it on with --dart-define=PROTECT_SCREEN=true (see screen_protection.dart).
 */
class MainActivity : FlutterActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // window.setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "rajbhavani/screen").setMethodCallHandler { call, result ->
            when (call.method) {
                "secure" -> {
                    val on = call.argument<Boolean>("on") ?: true
                    runOnUiThread {
                        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
                        else window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
                    }
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }
    }
}
