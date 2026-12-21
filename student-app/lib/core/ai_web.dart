import 'package:webview_flutter/webview_flutter.dart';

/// Forget every ChatGPT / Gemini login kept inside the app. Called on sign-out so the next student on the
/// same phone starts clean and signs in with their own account (like a separate browser profile).
Future<void> clearAiWebData() async {
  try {
    await WebViewCookieManager().clearCookies();
    final c = WebViewController();
    await c.clearLocalStorage();
    await c.clearCache();
  } catch (_) {
    /* no WebView on this platform */
  }
}
