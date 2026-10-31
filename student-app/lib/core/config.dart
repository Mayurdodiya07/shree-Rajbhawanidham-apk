import 'package:shared_preferences/shared_preferences.dart';

/// Default server address, set at build time:
///   flutter build apk --dart-define=API_URL=http://192.168.1.10:5000
/// 10.0.2.2 is the host PC as seen from the Android emulator.
const String kDefaultServerUrl = String.fromEnvironment('API_URL', defaultValue: 'http://10.0.2.2:5000');

/// The address can be changed inside the app (More tab / login screen), so a changing
/// WiFi IP never needs a new APK. Stored on the device.
class ServerConfig {
  ServerConfig._();

  static const _key = 'server_url';
  static String url = kDefaultServerUrl;

  static String get api => '$url/api';

  static Future<void> restore() async {
    final saved = (await SharedPreferences.getInstance()).getString(_key);
    if (saved != null && saved.isNotEmpty) url = saved;
  }

  /// Accepts "192.168.1.5:5000", "http://host:5000/" etc. Returns the cleaned address or null if invalid.
  static String? normalize(String input) {
    var v = input.trim();
    if (v.isEmpty) return null;
    if (!v.startsWith('http://') && !v.startsWith('https://')) v = 'http://$v';
    v = v.replaceAll(RegExp(r'/+$'), '');
    if (v.endsWith('/api')) v = v.substring(0, v.length - 4);
    final uri = Uri.tryParse(v);
    if (uri == null || uri.host.isEmpty) return null;
    return v;
  }

  static Future<void> save(String? value) async {
    final p = await SharedPreferences.getInstance();
    if (value == null) {
      await p.remove(_key);
      url = kDefaultServerUrl;
    } else {
      await p.setString(_key, value);
      url = value;
    }
  }
}

/// Turns a stored file path such as `/uploads/a.pdf` into a full URL.
String resolveUrl(String? path) {
  if (path == null || path.isEmpty) return '';
  if (path.startsWith('http://') || path.startsWith('https://')) return path;
  return '${ServerConfig.url}${path.startsWith('/') ? '' : '/'}$path';
}
