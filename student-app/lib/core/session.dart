import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'ai_web.dart';
import 'api.dart';
import 'notes_store.dart';
import 'outbox.dart';
import 'prefs.dart';
import 'push.dart';
import 'reminders.dart';
import 'study_timer.dart';

/// Logged-in student + chosen content language, persisted on the device.
class Session extends ChangeNotifier {
  Session._();
  static final Session instance = Session._();

  static const _kToken = 'token';
  static const _kUser = 'user';
  static const _kLang = 'lang';
  static const _kSavedId = 'saved_login_id';
  static const _kSavedPw = 'saved_login_pw'; // in Android Keystore-backed secure storage, never in plain prefs
  static const _kRemember = 'remember_me';
  static const _secure = FlutterSecureStorage();

  Map<String, dynamic>? user;
  /// Unread notices shown on the bell icon (updated whenever Home loads).
  final ValueNotifier<int> unread = ValueNotifier(0);

  /// A screen asks the shell to switch to a bottom-bar tab (1 roadmap, 2 tests, 3 study); the shell resets it to null.
  final ValueNotifier<int?> tabRequest = ValueNotifier(null);
  String lang = 'en';

  bool get loggedIn => Api.instance.token != null && user != null;
  String get name => (user?['name'] as String?) ?? '';

  Future<void> restore() async {
    final p = await SharedPreferences.getInstance();
    Api.instance.token = p.getString(_kToken);
    final raw = p.getString(_kUser);
    if (raw != null) user = jsonDecode(raw) as Map<String, dynamic>;
    lang = p.getString(_kLang) ?? (user?['language'] as String?) ?? 'en';
    Api.instance.onUnauthorized = logout;
    if (user != null) unawaited(refresh());
  }

  /// Re-reads the student from the server so name / photo changes made by the admin show up.
  Future<void> refresh() async {
    try {
      final res = await Api.instance.get('/auth/me');
      await updateUser(res['data'] as Map<String, dynamic>);
    } catch (_) {
      /* offline or token expired: keep what we have (a 401 already logs out) */
    }
  }

  /// What "Remember me" saved last time (to pre-fill the login form)
  Future<({String id, String password, bool remember})> savedLogin() async {
    final p = await SharedPreferences.getInstance();
    final remember = p.getBool(_kRemember) ?? true;
    String pw = '';
    if (remember) {
      try {
        pw = await _secure.read(key: _kSavedPw) ?? '';
      } catch (_) {}
    }
    return (id: remember ? p.getString(_kSavedId) ?? '' : '', password: pw, remember: remember);
  }

  /// remember = stay signed in and pre-fill the ID / password next time; otherwise the session ends when the app is
  /// closed and nothing is saved.
  Future<void> login(String identifier, String password, {bool remember = true}) async {
    final res = await Api.instance.post('/auth/login', {'identifier': identifier.trim(), 'password': password});
    final data = res['data'] as Map<String, dynamic>;
    final u = data['user'] as Map<String, dynamic>;
    if (u['role'] != 'student') {
      throw ApiException('This app is for students. Staff should use the admin panel.');
    }
    Api.instance.token = data['token'] as String;
    user = u;
    lang = (u['language'] as String?) ?? lang;
    final p = await SharedPreferences.getInstance();
    await p.setBool(_kRemember, remember);
    if (remember) {
      await p.setString(_kToken, Api.instance.token!);
      await p.setString(_kSavedId, identifier.trim());
      try {
        await _secure.write(key: _kSavedPw, value: password);
      } catch (_) {}
    } else {
      await p.remove(_kToken); // signed in for this app session only
      await p.remove(_kSavedId);
      try {
        await _secure.delete(key: _kSavedPw);
      } catch (_) {}
    }
    await p.setString(_kUser, jsonEncode(u));
    await p.setString(_kLang, lang);
    notifyListeners();
    Push.register(); // this phone now receives this student's notifications
    NotesStore.instance.reset(); // load this student's own notes
    unawaited(Outbox.instance.flush()); // anything this student saved offline earlier
    unawaited(Reminders.refresh());
  }

  Future<void> updateUser(Map<String, dynamic> u) async {
    user = u;
    final p = await SharedPreferences.getInstance();
    await p.setString(_kUser, jsonEncode(u));
    notifyListeners();
  }

  Future<void> setLang(String code) async {
    lang = code;
    final p = await SharedPreferences.getInstance();
    await p.setString(_kLang, code);
    notifyListeners();
  }

  Future<void> logout() async {
    await Push.unregister(); // before the token is cleared: the server must know which account to detach
    Api.instance.token = null;
    user = null;
    await clearAiWebData();
    // nothing personal stays usable on a shared phone (unsynced notes / offline items wait in that account's storage)
    await Api.instance.clearCache();
    NotesStore.instance.reset();
    await Reminders.cancelAll();
    await AppPrefs.instance.clearPersonal();
    await StudyTimer.instance.clear();
    final p = await SharedPreferences.getInstance();
    await p.remove(_kToken);
    await p.remove(_kUser);
    notifyListeners();
  }
}
