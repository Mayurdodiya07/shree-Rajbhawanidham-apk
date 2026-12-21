// Renders the real student screens against a running backend and saves PNG previews (and fails on layout overflow).
//
// Only runs when given a server and a student token (normal `flutter test` skips it):
//   flutter test test/screens_preview_test.dart --update-goldens \
//     --dart-define=PREVIEW_API=http://localhost:5000 --dart-define=PREVIEW_TOKEN=<student JWT>
// Output: test/preview/<screen>_<width>.png  (use a *_test database: it reads, and opening screens may record progress)
import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajbhavani_student/core/api.dart';
import 'package:rajbhavani_student/core/config.dart';
import 'package:rajbhavani_student/core/session.dart';
import 'package:rajbhavani_student/core/theme.dart';
import 'package:rajbhavani_student/screens/analytics_screen.dart';
import 'package:rajbhavani_student/screens/assignments_screen.dart';
import 'package:rajbhavani_student/screens/calculator_screen.dart';
import 'package:rajbhavani_student/screens/calendar_screen.dart';
import 'package:rajbhavani_student/screens/doubts_screen.dart';
import 'package:rajbhavani_student/screens/notes_screen.dart';
import 'package:rajbhavani_student/screens/quiz_screen.dart';
import 'package:rajbhavani_student/screens/register_screen.dart';
import 'package:rajbhavani_student/screens/search_screen.dart';
import 'package:rajbhavani_student/screens/settings_screen.dart';
import 'package:rajbhavani_student/screens/study_timer_screen.dart';
import 'package:rajbhavani_student/screens/attendance_screen.dart';
import 'package:rajbhavani_student/screens/notifications_screen.dart';
import 'package:rajbhavani_student/screens/profile_screen.dart';
import 'package:rajbhavani_student/screens/shell.dart';
import 'package:shared_preferences/shared_preferences.dart';

const _api = String.fromEnvironment('PREVIEW_API');
const _token = String.fromEnvironment('PREVIEW_TOKEN');

Future<void> _loadFonts() async {
  const dir = r'C:\flutter\bin\cache\artifacts\material_fonts';
  final roboto = FontLoader('Roboto');
  for (final f in ['roboto-regular.ttf', 'roboto-medium.ttf', 'roboto-bold.ttf', 'roboto-black.ttf', 'roboto-light.ttf']) {
    final file = File('$dir\\$f');
    if (file.existsSync()) roboto.addFont(Future.value(ByteData.view(file.readAsBytesSync().buffer)));
  }
  await roboto.load();
  final icons = FontLoader('MaterialIcons')..addFont(Future.value(ByteData.view(File('$dir\\materialicons-regular.otf').readAsBytesSync().buffer)));
  await icons.load();
}

/// Lets real network calls finish (the test clock is fake), then draws the result.
Future<void> _settle(WidgetTester t, {int rounds = 6}) async {
  for (var i = 0; i < rounds; i++) {
    await t.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 500)));
    await t.pump(const Duration(milliseconds: 300));
  }
}

void main() {
  final enabled = _api.isNotEmpty && _token.isNotEmpty;

  setUpAll(() async {
    if (!enabled) return;
    HttpOverrides.global = null; // allow real HTTP to the local test backend
    SharedPreferences.setMockInitialValues({'popups_seen': '[]'});
    // plugins with no implementation in tests: answer quietly
    for (final ch in ['plugins.it_nomtek.com/flutter_secure_storage', 'rajbhavani/screen']) {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(MethodChannel(ch), (_) async => null);
    }
    // notes are stored in the app documents folder: use a temp folder in tests
    final docs = Directory.systemTemp.createTempSync('rbsd_preview').path;
    TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(const MethodChannel('plugins.flutter.io/path_provider'), (_) async => docs);
    await _loadFonts();
    ServerConfig.url = _api;
    Api.instance.token = _token;
    final me = await HttpClient().getUrl(Uri.parse('$_api/api/auth/me')).then((r) {
      r.headers.set('Authorization', 'Bearer $_token');
      return r.close();
    }).then((r) => r.transform(utf8.decoder).join());
    Session.instance.user = (jsonDecode(me) as Map<String, dynamic>)['data'] as Map<String, dynamic>;
    Session.instance.lang = 'en';
  });

  Future<void> shoot(WidgetTester t, String name, double w, double h, Widget Function() build, {Future<void> Function(WidgetTester)? then, bool dark = false}) async {
    t.view.physicalSize = Size(w * 3, h * 3);
    t.view.devicePixelRatio = 3;
    addTearDown(t.view.reset);
    applyThemeBrightness(dark);
    addTearDown(() => applyThemeBrightness(false));
    await t.pumpWidget(MaterialApp(debugShowCheckedModeBanner: false, theme: buildTheme(dark: dark), home: build()));
    await _settle(t);
    // close the admin's launch pop-up if it opened
    final close = find.descendant(of: find.byType(Dialog), matching: find.byIcon(Icons.close));
    if (close.evaluate().isNotEmpty) {
      await t.tap(close.first);
      await _settle(t, rounds: 2);
    }
    if (then != null) await then(t);
    await expectLater(find.byType(MaterialApp), matchesGoldenFile('preview/${name}${dark ? '_dark' : ''}_${w.toInt()}.png'));
    // unmount and let banner / countdown / network-timeout timers finish so the test ends cleanly
    await t.pumpWidget(const SizedBox());
    await t.pump(const Duration(minutes: 2));
  }

  final sizes = [const Size(360, 800), const Size(320, 640), const Size(361, 2400)]; // 361 = full-length page
  for (final s in sizes) {
    for (final tab in [0, 1, 2, 3, 4]) {
      final names = ['home', 'roadmap', 'tests', 'study', 'more'];
      testWidgets('${names[tab]} ${s.width.toInt()}', (t) async {
        await shoot(t, names[tab], s.width, s.height, () => const Shell(), then: (t) async {
          if (tab == 0) return;
          Session.instance.tabRequest.value = tab;
          await _settle(t);
        });
      }, skip: !enabled);
    }
    for (final e in <String, Widget Function()>{
      'profile': () => const ProfileScreen(),
      'attendance': () => const AttendanceScreen(),
      'assignments': () => const AssignmentsScreen(),
      'notifications': () => const NotificationsScreen(),
    }.entries) {
      testWidgets('${e.key} ${s.width.toInt()}', (t) async => shoot(t, e.key, s.width, s.height, e.value), skip: !enabled);
    }
  }

  // feature-expansion screens (phone widths) and dark mode of the main screens
  final newScreens = <String, Widget Function()>{
    'calendar': () => const CalendarScreen(),
    'doubts': () => const DoubtsScreen(),
    'ask_doubt': () => const AskDoubtScreen(),
    'notes': () => const NotesScreen(),
    'quiz': () => const QuizScreen(),
    'timer': () => const StudyTimerScreen(),
    'timer_report': () => const StudyTimerScreen(initialTab: 1),
    'revisions': () => const StudyTimerScreen(initialTab: 2),
    'analytics': () => const AnalyticsScreen(),
    'search': () => const SearchScreen(),
    'settings': () => const SettingsScreen(),
    'calculator': () => const CalculatorScreen(),
    'register_docs': () => const RegisterScreen(initialStep: 1), // admission form, Documents step (Back / Continue row)
    'register_rules': () => const RegisterScreen(initialStep: 2),
  };
  for (final w in [const Size(360, 800), const Size(320, 640)]) {
    for (final e in newScreens.entries) {
      testWidgets('${e.key} ${w.width.toInt()}', (t) async => shoot(t, e.key, w.width, w.height, e.value), skip: !enabled);
    }
  }
  for (final e in <String, Widget Function()>{'analytics': () => const AnalyticsScreen(), 'quiz': () => const QuizScreen(), 'calendar': () => const CalendarScreen()}.entries) {
    testWidgets('${e.key} full', (t) async => shoot(t, e.key, 361, 2400, e.value), skip: !enabled);
  }
  for (final tab in [0, 2, 3, 4]) {
    final names = ['home', 'roadmap', 'tests', 'study', 'more'];
    testWidgets('${names[tab]} dark', (t) async {
      await shoot(t, names[tab], 360, 800, () => const Shell(), dark: true, then: (t) async {
        if (tab == 0) return;
        Session.instance.tabRequest.value = tab;
        await _settle(t);
      });
    }, skip: !enabled);
  }
  for (final e in <String, Widget Function()>{'calendar': () => const CalendarScreen(), 'analytics': () => const AnalyticsScreen(), 'quiz': () => const QuizScreen(), 'settings': () => const SettingsScreen(), 'notes': () => const NotesScreen(), 'calculator': () => const CalculatorScreen()}.entries) {
    testWidgets('${e.key} dark', (t) async => shoot(t, e.key, 360, 800, e.value, dark: true), skip: !enabled);
  }
}
