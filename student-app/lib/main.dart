import 'dart:async';

import 'package:flutter/material.dart';

import 'core/config.dart';
import 'core/outbox.dart';
import 'core/prefs.dart';
import 'core/push.dart';
import 'core/push_routes.dart';
import 'core/reminders.dart';
import 'core/screen_protection.dart';
import 'core/session.dart';
import 'core/study_timer.dart';
import 'core/theme.dart';
import 'screens/login_screen.dart';
import 'screens/shell.dart';

/// Edge colour of the opening poster (same as android res/values/colors.xml splash_red)
const kSplashRed = Color(0xFFA00202);

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const StudentApp());
}

class StudentApp extends StatefulWidget {
  const StudentApp({super.key});

  @override
  State<StudentApp> createState() => _StudentAppState();
}

class _StudentAppState extends State<StudentApp> with WidgetsBindingObserver {
  bool _ready = false;
  bool? _lastDark;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _start();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  /// Phone switched between light and dark: follow it when the student chose "System".
  @override
  void didChangePlatformBrightness() {
    if (AppPrefs.instance.themeMode == ThemeMode.system) setState(() {});
  }

  /// Back in the app: send anything saved offline.
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && Session.instance.loggedIn) unawaited(Outbox.instance.flush());
  }

  /// Loads the saved session while the poster is on screen; the poster stays at least 1.5 s so it can be seen.
  Future<void> _start() async {
    await Future.wait([
      () async {
        await applyScreenProtection();
        await ServerConfig.restore();
        await AppPrefs.instance.restore();
        await Session.instance.restore();
        await Outbox.instance.restore();
        await StudyTimer.instance.restore();
        // push notifications (only when the build has Firebase settings; see core/push.dart)
        Push.onOpen = openPushTarget;
        await Push.init();
        if (Session.instance.loggedIn) Push.register();
        // reminders made by the phone itself (calendar, revision, daily study time)
        Reminders.onOpen = openPushTarget;
        await Reminders.init();
        if (Session.instance.loggedIn) unawaited(Reminders.refresh());
      }(),
      Future<void>.delayed(const Duration(milliseconds: 1500)),
    ]);
    if (mounted) setState(() => _ready = true);
  }

  bool _dark() {
    final m = AppPrefs.instance.themeMode;
    if (m == ThemeMode.system) return WidgetsBinding.instance.platformDispatcher.platformBrightness == Brightness.dark;
    return m == ThemeMode.dark;
  }

  /// Colour tokens are read while widgets build, so after a theme switch every widget is rebuilt once.
  void _rebuildAll() {
    void mark(Element e) {
      e.markNeedsBuild();
      e.visitChildren(mark);
    }

    if (mounted) (context as Element).visitChildren(mark);
  }

  @override
  Widget build(BuildContext context) {
    if (!_ready) {
      return const MaterialApp(debugShowCheckedModeBanner: false, home: SplashView());
    }
    return ListenableBuilder(
      listenable: Listenable.merge([Session.instance, AppPrefs.instance]),
      builder: (context, _) {
        final dark = _dark();
        applyThemeBrightness(dark);
        if (_lastDark != null && _lastDark != dark) WidgetsBinding.instance.addPostFrameCallback((_) => _rebuildAll());
        _lastDark = dark;
        return MaterialApp(
          title: 'Shri Rajbhavani Saraswati Dham',
          debugShowCheckedModeBanner: false,
          navigatorKey: pushNavigatorKey,
          scaffoldMessengerKey: pushMessengerKey,
          theme: buildTheme(dark: dark),
          themeAnimationDuration: Duration.zero,
          builder: (context, child) {
            final mq = MediaQuery.of(context);
            final scale = AppPrefs.instance.textScale;
            return MediaQuery(data: mq.copyWith(textScaler: scale == 1.0 ? mq.textScaler : TextScaler.linear(scale)), child: child!);
          },
          home: Session.instance.loggedIn ? const Shell() : const LoginScreen(),
        );
      },
    );
  }
}

/// Opening poster (assets/splash.png), shown whole on any screen size - never stretched or cropped.
class SplashView extends StatelessWidget {
  const SplashView({super.key});

  @override
  Widget build(BuildContext context) => const Scaffold(
        backgroundColor: kSplashRed,
        body: SafeArea(child: Center(child: Image(image: AssetImage('assets/splash.png'), fit: BoxFit.contain, filterQuality: FilterQuality.high))),
      );
}
