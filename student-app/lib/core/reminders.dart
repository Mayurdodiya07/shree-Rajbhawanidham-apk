import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:timezone/data/latest.dart' as tzdata;
import 'package:timezone/timezone.dart' as tz;

import 'api.dart';
import 'format.dart';
import 'i18n.dart';
import 'prefs.dart';
import 'session.dart';

/// Reminders shown by the phone itself (no internet or Firebase needed):
///  - calendar items with a reminder (institute events, personal study blocks, revision reminders)
///  - the daily "time to study" reminder chosen in Settings
/// Times are in Indian Standard Time (the institute's time zone). Scheduling is "inexact" (no special alarm
/// permission): Android may deliver a reminder a few minutes late to save battery.
class Reminders {
  Reminders._();
  static final _plugin = FlutterLocalNotificationsPlugin();
  static bool _ready = false;
  static const _kIds = 'reminder_ids';
  static const _dailyId = 900001;

  /// Opens the page a reminder points at ({route, id}); set by main.dart.
  static void Function(Map<String, dynamic> data)? onOpen;

  static const _details = NotificationDetails(
    android: AndroidNotificationDetails('rbsd_reminders', 'Reminders', channelDescription: 'Study, revision and event reminders', importance: Importance.high, priority: Priority.high),
  );

  static Future<void> init() async {
    if (_ready || kIsWeb) return;
    try {
      tzdata.initializeTimeZones();
      tz.setLocalLocation(tz.getLocation('Asia/Kolkata'));
      await _plugin.initialize(
        settings: const InitializationSettings(android: AndroidInitializationSettings('@mipmap/ic_launcher')),
        onDidReceiveNotificationResponse: (r) {
          final p = r.payload;
          if (p == null || p.isEmpty) return;
          try {
            onOpen?.call((jsonDecode(p) as Map).cast<String, dynamic>());
          } catch (_) {}
        },
      );
      _ready = true;
    } catch (e) {
      debugPrint('Reminders unavailable: $e');
    }
  }

  /// Android 13+ asks the student once; returns false when notifications are blocked.
  static Future<bool> askPermission() async {
    if (!_ready) return false;
    final android = _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();
    return (await android?.requestNotificationsPermission()) ?? true;
  }

  static int _idOf(String key) => key.codeUnits.fold<int>(7, (h, c) => (h * 31 + c) & 0x3fffffff) % 800000 + 1000;

  static Future<void> _schedule(int id, DateTime when, String title, String body, Map<String, dynamic> payload) async {
    final at = tz.TZDateTime.from(when, tz.local);
    if (at.isBefore(tz.TZDateTime.now(tz.local).add(const Duration(seconds: 30)))) return;
    await _plugin.zonedSchedule(id: id, scheduledDate: at, notificationDetails: _details, androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle, title: title, body: body, payload: jsonEncode(payload));
  }

  /// Re-plans the reminders of the next 30 days from the student's calendar (server + personal entries).
  static Future<void> refresh() async {
    if (!_ready || !Session.instance.loggedIn) return;
    final p = await SharedPreferences.getInstance();
    try {
      final now = DateTime.now();
      final res = await Api.instance.get('/student/calendar', query: {'from': now.toUtc().toIso8601String(), 'to': now.add(const Duration(days: 30)).toUtc().toIso8601String()});
      final items = (res['data'] as List).cast<Map<String, dynamic>>();
      final old = (p.getStringList(_kIds) ?? const []).map(int.parse);
      for (final id in old) {
        await _plugin.cancel(id: id);
      }
      final ids = <String>[];
      if (AppPrefs.instance.remindersOn) {
        for (final it in items) {
          final mins = (it['remindMinutes'] as num?)?.toInt();
          final start = parseDate(it['startAt']);
          if (mins == null || start == null || it['done'] == true) continue;
          final id = _idOf('${it['id']}');
          final title = loc(it['title']);
          final body = '${tr('cal_kind_${it['kind']}')} · ${fmtDateTime(it['startAt'])}';
          await _schedule(id, start.subtract(Duration(minutes: mins)), title, body, {'route': 'calendar', 'id': '${it['refId'] ?? ''}'});
          ids.add('$id');
        }
      }
      await p.setStringList(_kIds, ids);
    } catch (e) {
      debugPrint('Reminder refresh skipped: $e'); // offline: keep the reminders planned last time
    }
    await _planDaily();
  }

  static Future<void> _planDaily() async {
    if (!_ready) return;
    await _plugin.cancel(id: _dailyId);
    final m = AppPrefs.instance.studyReminderMinutes;
    if (m == null || !AppPrefs.instance.remindersOn) return;
    final now = tz.TZDateTime.now(tz.local);
    var at = tz.TZDateTime(tz.local, now.year, now.month, now.day, m ~/ 60, m % 60);
    if (!at.isAfter(now)) at = at.add(const Duration(days: 1));
    await _plugin.zonedSchedule(
      id: _dailyId,
      scheduledDate: at,
      notificationDetails: _details,
      androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
      title: tr('studyReminderTitle'),
      body: tr('studyReminderBody'),
      payload: jsonEncode({'route': 'timer'}),
      matchDateTimeComponents: DateTimeComponents.time, // every day at this time
    );
  }

  static Future<void> planDaily() => _planDaily();

  /// One-off reminder (e.g. end of a Pomodoro phase)
  static Future<void> scheduleOnce(int id, DateTime when, String title, String body, Map<String, dynamic> payload) async {
    if (!_ready) return;
    try {
      await _plugin.cancel(id: id);
      await _schedule(id, when, title, body, payload);
    } catch (e) {
      debugPrint('Reminder not set: $e');
    }
  }

  static Future<void> cancelId(int id) async {
    if (!_ready) return;
    try {
      await _plugin.cancel(id: id);
    } catch (_) {}
  }

  /// Sign out: nothing personal keeps ringing on a shared phone.
  static Future<void> cancelAll() async {
    if (!_ready) return;
    await _plugin.cancelAll();
    final p = await SharedPreferences.getInstance();
    await p.remove(_kIds);
  }
}
