import 'package:firebase_core/firebase_core.dart';
import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'api.dart';
import 'session.dart';

/// Push notifications (Firebase Cloud Messaging).
///
/// Firebase settings are passed at build time, so no google-services.json is needed and a build without them
/// simply has push switched off (everything else works, notifications still appear in the in-app list):
///   flutter build apk --dart-define=FIREBASE_API_KEY=... --dart-define=FIREBASE_APP_ID=1:...:android:...
///                     --dart-define=FIREBASE_SENDER_ID=... --dart-define=FIREBASE_PROJECT_ID=...
/// Values: Firebase console -> Project settings -> Your apps -> Android app "com.rajbhavani.rajbhavani_student".
/// Use a separate Firebase project for test builds so test pushes never reach real students.
const _apiKey = String.fromEnvironment('FIREBASE_API_KEY');
const _appId = String.fromEnvironment('FIREBASE_APP_ID');
const _senderId = String.fromEnvironment('FIREBASE_SENDER_ID');
const _projectId = String.fromEnvironment('FIREBASE_PROJECT_ID');

bool get pushConfigured => _apiKey.isNotEmpty && _appId.isNotEmpty && _senderId.isNotEmpty && _projectId.isNotEmpty;

const _options = FirebaseOptions(apiKey: _apiKey, appId: _appId, messagingSenderId: _senderId, projectId: _projectId);

/// Lets a notification tap open a screen from anywhere (set on the MaterialApp in main.dart)
final pushNavigatorKey = GlobalKey<NavigatorState>();
final pushMessengerKey = GlobalKey<ScaffoldMessengerState>();

@pragma('vm:entry-point')
Future<void> _onBackgroundMessage(RemoteMessage message) async {
  // the system tray shows the notification itself; nothing else to do in the background
  if (pushConfigured && Firebase.apps.isEmpty) await Firebase.initializeApp(options: _options);
}

class Push {
  Push._();

  static bool _ready = false;
  static String? _token;

  /// Opens the screen a notification points at ({type, route, id}). Set by main.dart.
  static void Function(Map<String, dynamic> data)? onOpen;

  static Future<void> init() async {
    if (!pushConfigured || _ready || kIsWeb) return;
    try {
      await Firebase.initializeApp(options: _options);
      FirebaseMessaging.onBackgroundMessage(_onBackgroundMessage);
      _ready = true;
      FirebaseMessaging.onMessageOpenedApp.listen((m) => onOpen?.call(m.data));
      final initial = await FirebaseMessaging.instance.getInitialMessage();
      if (initial != null) Future.delayed(const Duration(milliseconds: 900), () => onOpen?.call(initial.data));
      // app in the foreground: Android shows nothing by itself, so show a snackbar with an Open action
      FirebaseMessaging.onMessage.listen((m) {
        final n = m.notification;
        if (n == null) return;
        pushMessengerKey.currentState?.showSnackBar(SnackBar(
          content: Text([n.title, n.body].where((e) => (e ?? '').isNotEmpty).join('\n')),
          duration: const Duration(seconds: 6),
          action: SnackBarAction(label: 'OPEN', onPressed: () => onOpen?.call(m.data)),
        ));
      });
      FirebaseMessaging.instance.onTokenRefresh.listen((t) => register(token: t));
    } catch (e) {
      debugPrint('Push setup failed: $e');
    }
  }

  /// Sends this phone's token to the server for the signed-in student (call after login / app start)
  static Future<void> register({String? token}) async {
    if (!_ready || !Session.instance.loggedIn) return;
    try {
      await FirebaseMessaging.instance.requestPermission();
      final t = token ?? await FirebaseMessaging.instance.getToken();
      if (t == null) return;
      _token = t;
      await Api.instance.post('/student/devices', {'token': t, 'platform': 'android', 'lang': Session.instance.lang});
    } catch (e) {
      debugPrint('Push token registration failed: $e');
    }
  }

  /// Stops pushes to this phone for the account that is signing out (call before the token is cleared)
  static Future<void> unregister() async {
    if (!_ready || Api.instance.token == null) return;
    try {
      final t = _token ?? await FirebaseMessaging.instance.getToken();
      if (t != null) await Api.instance.delete('/student/devices?token=${Uri.encodeQueryComponent(t)}');
    } catch (_) {/* signing out must never fail because of this */}
  }
}
