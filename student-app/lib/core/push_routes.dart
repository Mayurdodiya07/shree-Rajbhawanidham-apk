import 'package:flutter/material.dart';

import '../screens/assignments_screen.dart';
import '../screens/attendance_screen.dart';
import '../screens/calendar_screen.dart';
import '../screens/doubts_screen.dart';
import '../screens/notes_screen.dart';
import '../screens/quiz_screen.dart';
import '../screens/study_timer_screen.dart';
import '../screens/live_screen.dart';
import '../screens/more_screen.dart' show FeesPage;
import '../screens/notifications_screen.dart';
import '../screens/tests_screen.dart';
import '../widgets/brand.dart';
import 'i18n.dart';
import 'push.dart';
import 'session.dart';

/// Opens the screen a notification points at. Used for push taps and for taps in the notification list.
/// data = { type, route, id } as sent by the server.
void openPushTarget(Map<String, dynamic> data) {
  final nav = pushNavigatorKey.currentState;
  if (nav == null || !Session.instance.loggedIn) return;
  final route = '${data['route'] ?? ''}';
  final id = '${data['id'] ?? ''}';
  Widget page;
  switch (route) {
    case 'assignment':
      page = AssignmentsScreen(openId: id.isEmpty ? null : id);
    case 'attendance':
      page = const AttendanceScreen();
    case 'fees':
      page = const FeesPage();
    case 'live':
      page = const LiveScreen();
    case 'test':
      page = Scaffold(appBar: BrandAppBar(title: tr('nav_tests')), body: const TestsScreen());
    case 'calendar':
      page = const CalendarScreen();
    case 'doubt':
      page = DoubtsScreen(openId: id.isEmpty ? null : id);
    case 'quiz':
      page = const QuizScreen();
    case 'timer':
      page = const StudyTimerScreen();
    case 'notes':
      page = NotesScreen(openId: id.isEmpty ? null : id);
    default:
      page = const NotificationsScreen(onOpen: openPushTarget);
  }
  nav.push(MaterialPageRoute(builder: (_) => page));
}
