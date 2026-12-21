import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

/// Screenshot / screen-recording / screen-share protection (Android FLAG_SECURE, set in MainActivity).
///
/// TODO (do this LAST, before the real release): it is OFF for now so screenshots can be shared while
/// testing. Turn it on for a build with:
///   flutter build apk --dart-define=PROTECT_SCREEN=true
/// or permanently by uncommenting the setFlags line in MainActivity.kt.
const bool kProtectScreen = bool.fromEnvironment('PROTECT_SCREEN');

const _channel = MethodChannel('rajbhavani/screen');

Future<void> applyScreenProtection() async {
  if (!kProtectScreen) return;
  await setScreenSecure(true);
}

/// Switches FLAG_SECURE on or off for the current screen. Offline (downloaded) lectures and PDFs turn it on while
/// they are open - always, regardless of [kProtectScreen] - and restore the app-wide setting when closed.
Future<void> setScreenSecure(bool on) async {
  try {
    await _channel.invokeMethod<void>('secure', {'on': on});
  } on PlatformException {
    /* ignore */
  } on MissingPluginException {
    /* not running on Android */
  }
}

/// Number of exam screens (test, result / answer review) currently open. Protection stays on while any is open, even
/// when one screen replaces another (the new screen starts before the old one is disposed).
int _secureDepth = 0;

/// Call when leaving a protected screen: keeps protection on if the whole app is protected or an exam screen is open.
Future<void> restoreScreenSecure() => setScreenSecure(kProtectScreen || _secureDepth > 0);

/// Wraps an examination screen (questions, answers, solutions): screenshots and screen recording are blocked while it
/// is visible. Nests safely with other protected screens.
class SecureScreen extends StatefulWidget {
  const SecureScreen({super.key, required this.child});
  final Widget child;

  @override
  State<SecureScreen> createState() => _SecureScreenState();
}

class _SecureScreenState extends State<SecureScreen> {
  @override
  void initState() {
    super.initState();
    _secureDepth++;
    setScreenSecure(true);
  }

  @override
  void dispose() {
    _secureDepth = _secureDepth > 0 ? _secureDepth - 1 : 0;
    restoreScreenSecure();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}
