import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';

/// Logged-in student + chosen content language, persisted on the device.
class Session extends ChangeNotifier {
  Session._();
  static final Session instance = Session._();

  static const _kToken = 'token';
  static const _kUser = 'user';
  static const _kLang = 'lang';

  Map<String, dynamic>? user;
  /// Unread notices shown on the bell icon (updated whenever Home loads).
  final ValueNotifier<int> unread = ValueNotifier(0);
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

  Future<void> login(String identifier, String password) async {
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
    await p.setString(_kToken, Api.instance.token!);
    await p.setString(_kUser, jsonEncode(u));
    await p.setString(_kLang, lang);
    notifyListeners();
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
    Api.instance.token = null;
    user = null;
    final p = await SharedPreferences.getInstance();
    await p.remove(_kToken);
    await p.remove(_kUser);
    notifyListeners();
  }
}
