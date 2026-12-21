import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'api.dart';
import 'session.dart';

/// Writes made while offline (study sessions, personal calendar entries). Each item carries a `clientId`, so the
/// server stores it once even if it is sent twice. Sent in order when the connection is back.
/// Never used for tests, answers or payments: those must reach the server live.
class Outbox extends ChangeNotifier {
  Outbox._();
  static final Outbox instance = Outbox._();
  static const _k = 'outbox_v1';

  final List<Map<String, dynamic>> _items = [];
  bool _flushing = false;
  Timer? _timer;

  String? get _me => Session.instance.user?['_id'] as String?;
  /// queued writes of the signed-in student (another account's items wait for that account)
  int get pending => _items.where((e) => e['owner'] == _me).length;
  List<Map<String, dynamic>> itemsOf(String kind) => _items.where((e) => e['kind'] == kind && e['owner'] == _me).toList();

  Future<void> restore() async {
    final p = await SharedPreferences.getInstance();
    final raw = p.getString(_k);
    _items
      ..clear()
      ..addAll(raw == null ? const [] : (jsonDecode(raw) as List).cast<Map<String, dynamic>>());
    Api.instance.online.addListener(_onOnline);
    _timer ??= Timer.periodic(const Duration(minutes: 1), (_) => flush());
    if (_items.isNotEmpty) unawaited(flush());
  }

  void _onOnline() {
    if (Api.instance.online.value && _items.isNotEmpty) flush();
  }

  Future<void> _save() async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_k, jsonEncode(_items));
    notifyListeners();
  }

  /// Sends now if possible; if the phone is offline the write is queued. Returns the server data when sent.
  Future<Map<String, dynamic>?> send(String kind, String method, String path, Map<String, dynamic> body) async {
    try {
      final res = method == 'PUT' ? await Api.instance.put(path, body) : method == 'DELETE' ? await Api.instance.delete(path) : await Api.instance.post(path, body);
      return res['data'] is Map<String, dynamic> ? res['data'] as Map<String, dynamic> : <String, dynamic>{};
    } on ApiException catch (e) {
      if (!e.isNetwork) rethrow; // the server refused it: tell the student now
      _items.add({'kind': kind, 'method': method, 'path': path, 'body': body, 'owner': _me, 'at': DateTime.now().toIso8601String()});
      await _save();
      return null;
    }
  }

  Future<void> flush() async {
    if (_flushing || _items.isEmpty || _me == null || Api.instance.token == null) return;
    _flushing = true;
    try {
      for (;;) {
        final idx = _items.indexWhere((e) => e['owner'] == _me);
        if (idx < 0) break;
        final it = _items[idx];
        try {
          final path = it['path'] as String;
          final body = (it['body'] as Map).cast<String, dynamic>();
          switch (it['method']) {
            case 'PUT':
              await Api.instance.put(path, body);
            case 'DELETE':
              await Api.instance.delete(path);
            default:
              await Api.instance.post(path, body);
          }
        } on ApiException catch (e) {
          if (e.isNetwork) break; // still offline: keep the queue as it is
          // refused by the server (e.g. the entry was deleted elsewhere): drop it so the queue never blocks
          debugPrint('Outbox item dropped (${e.status}): ${e.message}');
        }
        _items.removeAt(idx);
        await _save();
      }
    } finally {
      _flushing = false;
    }
  }

  Future<void> clear() async {
    _items.clear();
    await _save();
  }
}
