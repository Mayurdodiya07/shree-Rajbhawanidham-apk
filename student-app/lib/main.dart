import 'package:flutter/material.dart';

import 'core/config.dart';
import 'core/screen_protection.dart';
import 'core/session.dart';
import 'core/theme.dart';
import 'screens/login_screen.dart';
import 'screens/shell.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await applyScreenProtection();
  await ServerConfig.restore();
  await Session.instance.restore();
  runApp(const StudentApp());
}

class StudentApp extends StatelessWidget {
  const StudentApp({super.key});

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Session.instance,
      builder: (context, _) => MaterialApp(
        title: 'Rajbhavani Dham',
        debugShowCheckedModeBanner: false,
        theme: buildTheme(),
        home: Session.instance.loggedIn ? const Shell() : const LoginScreen(),
      ),
    );
  }
}
