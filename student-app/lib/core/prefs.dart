import 'dart:convert';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Device-only personal settings: theme, reminders, search and calculator history.
/// (Language lives in Session; notification categories + study target are stored on the server, see settings_screen.)
class AppPrefs extends ChangeNotifier {
  AppPrefs._();
  static final AppPrefs instance = AppPrefs._();

  static const _kTheme = 'theme_mode';
  static const _kReminders = 'reminders_on';
  static const _kStudyTime = 'study_reminder_time';
  static const _kSearch = 'search_history';
  static const _kCalc = 'calc_history';
  static const _kTextScale = 'text_scale';

  ThemeMode themeMode = ThemeMode.light;
  bool remindersOn = true;
  /// daily "time to study" reminder (minutes after midnight), null = off
  int? studyReminderMinutes;
  double textScale = 1.0;
  List<String> searchHistory = [];
  List<String> calcHistory = [];

  Future<void> restore() async {
    final p = await SharedPreferences.getInstance();
    themeMode = switch (p.getString(_kTheme)) { 'dark' => ThemeMode.dark, 'system' => ThemeMode.system, _ => ThemeMode.light };
    remindersOn = p.getBool(_kReminders) ?? true;
    studyReminderMinutes = p.getInt(_kStudyTime);
    textScale = p.getDouble(_kTextScale) ?? 1.0;
    searchHistory = p.getStringList(_kSearch) ?? [];
    calcHistory = p.getStringList(_kCalc) ?? [];
  }

  Future<void> setThemeMode(ThemeMode m) async {
    themeMode = m;
    final p = await SharedPreferences.getInstance();
    await p.setString(_kTheme, m.name);
    notifyListeners();
  }

  Future<void> setRemindersOn(bool v) async {
    remindersOn = v;
    final p = await SharedPreferences.getInstance();
    await p.setBool(_kReminders, v);
    notifyListeners();
  }

  Future<void> setStudyReminder(int? minutes) async {
    studyReminderMinutes = minutes;
    final p = await SharedPreferences.getInstance();
    minutes == null ? await p.remove(_kStudyTime) : await p.setInt(_kStudyTime, minutes);
    notifyListeners();
  }

  Future<void> setTextScale(double v) async {
    textScale = v;
    final p = await SharedPreferences.getInstance();
    await p.setDouble(_kTextScale, v);
    notifyListeners();
  }

  Future<void> addSearch(String q) async {
    final t = q.trim();
    if (t.length < 2) return;
    searchHistory = [t, ...searchHistory.where((x) => x.toLowerCase() != t.toLowerCase())].take(12).toList();
    final p = await SharedPreferences.getInstance();
    await p.setStringList(_kSearch, searchHistory);
    notifyListeners();
  }

  Future<void> clearSearch() async {
    searchHistory = [];
    final p = await SharedPreferences.getInstance();
    await p.remove(_kSearch);
    notifyListeners();
  }

  Future<void> addCalc(String line) async {
    calcHistory = [line, ...calcHistory].take(40).toList();
    final p = await SharedPreferences.getInstance();
    await p.setStringList(_kCalc, calcHistory);
    notifyListeners();
  }

  Future<void> clearCalc() async {
    calcHistory = [];
    final p = await SharedPreferences.getInstance();
    await p.remove(_kCalc);
    notifyListeners();
  }

  /// Personal data kept on the phone is removed when the student signs out (shared phones).
  Future<void> clearPersonal() async {
    searchHistory = [];
    calcHistory = [];
    final p = await SharedPreferences.getInstance();
    await p.remove(_kSearch);
    await p.remove(_kCalc);
    notifyListeners();
  }
}

/// Random id made on the phone (lets the server store an offline-created item exactly once)
String newClientId() {
  final r = Random.secure();
  return List.generate(16, (_) => r.nextInt(256).toRadixString(16).padLeft(2, '0')).join();
}

String jsonOf(Object? v) => jsonEncode(v);
