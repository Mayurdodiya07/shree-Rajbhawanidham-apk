import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:flutter/foundation.dart' show ValueNotifier;
import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart' show MediaType;
import 'package:shared_preferences/shared_preferences.dart';

import 'config.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.status, this.code, this.details});
  final String message;
  final int? status;
  final String? code; // machine-readable reason from the server, e.g. AI quota errors
  final dynamic details; // extra data sent with an error (e.g. the stored attempt id, the server copy of a note)
  /// no answer from the server at all (offline, timeout): status is null
  bool get isNetwork => status == null;
  @override
  String toString() => message;
}

/// A file part with an explicit image/PDF content type and a proper file extension, so the server never
/// rejects a valid photo because the phone gave the temp file an odd name (cropped / camera images).
Future<http.MultipartFile> _filePart(String field, String filePath) {
  const types = {
    'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp', 'pdf': 'application/pdf',
    'doc': 'application/msword', 'docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  };
  final base = filePath.split(RegExp(r'[\/]')).last;
  final dot = base.lastIndexOf('.');
  final ext = dot >= 0 ? base.substring(dot + 1).toLowerCase() : '';
  final mime = types[ext] ?? 'image/jpeg';
  final name = types.containsKey(ext) ? base : '$base.jpg';
  return http.MultipartFile.fromPath(field, filePath, filename: name, contentType: MediaType.parse(mime));
}

/// Thin JSON client for the student API. Every response is `{ success, data, meta?, message? }`.
class Api {
  Api._();
  static final Api instance = Api._();

  String? token;

  /// false after a request could not reach the server; true again on the next answer. Drives the offline banner and sync.
  final ValueNotifier<bool> online = ValueNotifier(true);

  /// Read-only pages that keep working offline from the last copy. Never test papers / attempts, fees or payments.
  static final _cacheable = RegExp(r'^/student/(roadmap(/plan|/progress)?|syllabus|notices|events|home|dashboard|materials|history|bookmarks|subjects|study/overview|batch(/extra)?|calendar(/upcoming)?|calendar/personal|attendance|milestones|current-affairs|reading-links|notifications|app-info|banners|popups)$');
  static const _cachePrefix = 'apicache:';

  String _cacheKey(String path, Map<String, dynamic>? query) {
    final q = query == null || query.isEmpty ? '' : '?${(query.keys.toList()..sort()).map((k) => '$k=${query[k]}').join('&')}';
    return '$_cachePrefix$path$q';
  }

  /// Removes every offline copy (sign out).
  Future<void> clearCache() async {
    final p = await SharedPreferences.getInstance();
    for (final k in p.getKeys().where((k) => k.startsWith(_cachePrefix)).toList()) {
      await p.remove(k);
    }
  }

  /// Called when the server rejects the token (expired / account disabled).
  void Function()? onUnauthorized;

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (token != null) 'Authorization': 'Bearer $token',
      };

  Uri _uri(String path, [Map<String, dynamic>? query]) => Uri.parse('${ServerConfig.api}$path').replace(
        queryParameters: query?.map((k, v) => MapEntry(k, '$v')),
      );

  /// GET. For the read-only pages listed in [_cacheable] the last answer is kept on the phone and returned (marked
  /// with '_offline': true and '_cachedAt') when the server cannot be reached.
  Future<Map<String, dynamic>> get(String path, {Map<String, dynamic>? query}) async {
    final cacheable = _cacheable.hasMatch(path);
    try {
      final res = await _send(() => http.get(_uri(path, query), headers: _headers));
      if (cacheable) {
        final body = jsonEncode({...res, '_cachedAt': DateTime.now().toIso8601String()});
        if (body.length < 600000) {
          SharedPreferences.getInstance().then((p) => p.setString(_cacheKey(path, query), body)).catchError((_) => false);
        }
      }
      return res;
    } on ApiException catch (e) {
      if (!cacheable || !e.isNetwork) rethrow;
      final p = await SharedPreferences.getInstance();
      final raw = p.getString(_cacheKey(path, query));
      if (raw == null) rethrow;
      return {...(jsonDecode(raw) as Map<String, dynamic>), '_offline': true};
    }
  }

  Future<Map<String, dynamic>> post(String path, [Object? body]) =>
      _send(() => http.post(_uri(path), headers: _headers, body: jsonEncode(body ?? {})));

  Future<Map<String, dynamic>> put(String path, [Object? body]) =>
      _send(() => http.put(_uri(path), headers: _headers, body: jsonEncode(body ?? {})));

  Future<Map<String, dynamic>> delete(String path) => _send(() => http.delete(_uri(path), headers: _headers));

  /// Raw bytes of a protected file (exam paper / solution) streamed by the API with the student's token.
  /// Errors come back as the usual JSON message, e.g. "Submit the test first".
  Future<Uint8List> getBytes(String path) async {
    http.Response res;
    try {
      res = await http.get(_uri(path), headers: _headers).timeout(const Duration(minutes: 2));
    } on TimeoutException {
      throw ApiException('The server is taking too long to respond. Please try again.');
    } on SocketException {
      throw ApiException('Cannot reach the server. Check your internet connection.');
    } on http.ClientException {
      throw ApiException('Cannot reach the server. Check your internet connection.');
    }
    if (res.statusCode == 200) return res.bodyBytes;
    String msg = 'Could not load the file (${res.statusCode}).';
    try {
      msg = (jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>)['message'] as String? ?? msg;
    } catch (_) {}
    throw ApiException(msg, status: res.statusCode);
  }

  /// Multipart upload of one file (field name `file`).
  Future<Map<String, dynamic>> postFile(String path, String filePath) => _send(() async {
        final req = http.MultipartRequest('POST', _uri(path))
          ..headers.addAll({if (token != null) 'Authorization': 'Bearer $token'})
          ..files.add(await _filePart('file', filePath));
        return http.Response.fromStream(await req.send());
      });

  /// Multipart form with text fields and several files per field name (used for admission + payment proofs).
  Future<Map<String, dynamic>> postMultipart(String path, {Map<String, String> fields = const {}, Map<String, List<String>> files = const {}}) =>
      _send(() async {
        final req = http.MultipartRequest('POST', _uri(path))
          ..headers.addAll({if (token != null) 'Authorization': 'Bearer $token'})
          ..fields.addAll(fields);
        for (final e in files.entries) {
          for (final f in e.value) {
            req.files.add(await _filePart(e.key, f));
          }
        }
        return http.Response.fromStream(await req.send());
      }, timeout: const Duration(minutes: 3));

  Future<Map<String, dynamic>> _send(Future<http.Response> Function() call, {Duration timeout = const Duration(seconds: 20)}) async {
    http.Response res;
    try {
      res = await call().timeout(timeout);
    } on TimeoutException {
      online.value = false;
      throw ApiException('The server is taking too long to respond. Please try again.');
    } on SocketException {
      online.value = false;
      throw ApiException('Cannot reach the server. Check your internet connection.');
    } on http.ClientException {
      online.value = false;
      throw ApiException('Cannot reach the server. Check your internet connection.');
    }
    online.value = true;

    Map<String, dynamic> json;
    try {
      json = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (_) {
      throw ApiException('Unexpected server response (${res.statusCode}).', status: res.statusCode);
    }
    if (res.statusCode == 401 && token != null) onUnauthorized?.call();
    if (res.statusCode >= 400 || json['success'] == false) {
      throw ApiException((json['message'] as String?) ?? 'Something went wrong.', status: res.statusCode, code: json['code'] as String?, details: json['details']);
    }
    return json;
  }
}
