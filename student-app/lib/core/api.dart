import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;
import 'package:http_parser/http_parser.dart' show MediaType;

import 'config.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.status});
  final String message;
  final int? status;
  @override
  String toString() => message;
}

/// A file part with an explicit image/PDF content type and a proper file extension, so the server never
/// rejects a valid photo because the phone gave the temp file an odd name (cropped / camera images).
Future<http.MultipartFile> _filePart(String field, String filePath) {
  const types = {'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'png': 'image/png', 'webp': 'image/webp', 'pdf': 'application/pdf'};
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

  /// Called when the server rejects the token (expired / account disabled).
  void Function()? onUnauthorized;

  Map<String, String> get _headers => {
        'Content-Type': 'application/json',
        if (token != null) 'Authorization': 'Bearer $token',
      };

  Uri _uri(String path, [Map<String, dynamic>? query]) => Uri.parse('${ServerConfig.api}$path').replace(
        queryParameters: query?.map((k, v) => MapEntry(k, '$v')),
      );

  Future<Map<String, dynamic>> get(String path, {Map<String, dynamic>? query}) =>
      _send(() => http.get(_uri(path, query), headers: _headers));

  Future<Map<String, dynamic>> post(String path, [Object? body]) =>
      _send(() => http.post(_uri(path), headers: _headers, body: jsonEncode(body ?? {})));

  Future<Map<String, dynamic>> put(String path, [Object? body]) =>
      _send(() => http.put(_uri(path), headers: _headers, body: jsonEncode(body ?? {})));

  Future<Map<String, dynamic>> delete(String path) => _send(() => http.delete(_uri(path), headers: _headers));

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
      throw ApiException('The server is taking too long to respond. Please try again.');
    } on SocketException {
      throw ApiException('Cannot reach the server. Check your internet connection.');
    } on http.ClientException {
      throw ApiException('Cannot reach the server. Check your internet connection.');
    }

    Map<String, dynamic> json;
    try {
      json = jsonDecode(utf8.decode(res.bodyBytes)) as Map<String, dynamic>;
    } catch (_) {
      throw ApiException('Unexpected server response (${res.statusCode}).', status: res.statusCode);
    }
    if (res.statusCode == 401 && token != null) onUnauthorized?.call();
    if (res.statusCode >= 400 || json['success'] == false) {
      throw ApiException((json['message'] as String?) ?? 'Something went wrong.', status: res.statusCode);
    }
    return json;
  }
}
