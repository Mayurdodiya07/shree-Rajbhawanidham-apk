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
  try {
    await _channel.invokeMethod<void>('secure', {'on': true});
  } on PlatformException {
    /* ignore */
  } on MissingPluginException {
    /* not running on Android */
  }
}
