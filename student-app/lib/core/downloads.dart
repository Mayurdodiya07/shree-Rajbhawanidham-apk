import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:math';
import 'dart:typed_data';

import 'package:cryptography/cryptography.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:path_provider/path_provider.dart';

import 'api.dart';
import 'config.dart';
import 'session.dart';

/// Offline lectures / PDFs. Standard "protected offline content" approach:
///  * the file is fetched from the server with the student's own login (the server only allows items the admin enabled),
///  * it is AES-256-CTR encrypted while it is written, into the app's PRIVATE storage (no gallery, no Downloads folder,
///    not reachable by file managers or other apps),
///  * the key lives in Android Keystore (flutter_secure_storage) and is tied to the student's account on this phone,
///  * playback happens only inside the app: video through a localhost-only server that decrypts on the fly (no plain copy
///    is ever written), PDFs are decrypted in memory,
///  * there is no share / export button anywhere, and the player screens switch on screen-capture protection.
class DownloadManager extends ChangeNotifier {
  DownloadManager._();
  static final DownloadManager instance = DownloadManager._();

  static const _storage = FlutterSecureStorage();
  static final _cipher = AesCtr.with256bits(macAlgorithm: MacAlgorithm.empty);
  static const _chunk = 1 << 20; // 1 MiB

  /// Download progress 0..1 by material id (only while a download is running).
  final ValueNotifier<Map<String, double>> progress = ValueNotifier({});
  final Set<String> _cancelled = {};

  String? get _uid => Session.instance.user?['_id'] as String?;

  Future<Directory> _dir() async {
    final base = await getApplicationSupportDirectory();
    final d = Directory('${base.path}${Platform.pathSeparator}offline${Platform.pathSeparator}${_uid ?? 'none'}');
    if (!await d.exists()) await d.create(recursive: true);
    return d;
  }

  Future<SecretKey> _key() async {
    final name = 'offline_key_${_uid ?? 'none'}';
    var v = await _storage.read(key: name);
    if (v == null) {
      final r = Random.secure();
      v = base64.encode(List<int>.generate(32, (_) => r.nextInt(256)));
      await _storage.write(key: name, value: v);
    }
    return SecretKey(base64.decode(v));
  }

  // ---- index -------------------------------------------------------------------------------------------------

  Future<File> _indexFile() async => File('${(await _dir()).path}${Platform.pathSeparator}index.json');

  Future<List<Map<String, dynamic>>> items() async {
    if (_uid == null) return [];
    try {
      final f = await _indexFile();
      if (!await f.exists()) return [];
      final list = jsonDecode(await f.readAsString()) as List;
      return list.cast<Map<String, dynamic>>();
    } catch (_) {
      return [];
    }
  }

  Future<void> _saveIndex(List<Map<String, dynamic>> list) async {
    await (await _indexFile()).writeAsString(jsonEncode(list));
    notifyListeners();
  }

  Future<Map<String, dynamic>?> find(String id) async {
    for (final e in await items()) {
      if (e['id'] == id) return e;
    }
    return null;
  }

  Future<bool> has(String id) async => (await find(id)) != null;

  // ---- download ----------------------------------------------------------------------------------------------

  void cancel(String id) => _cancelled.add(id);

  void _setProgress(String id, double? v) {
    final m = Map<String, double>.from(progress.value);
    if (v == null) {
      m.remove(id);
    } else {
      m[id] = v;
    }
    progress.value = m;
  }

  /// Downloads item [m] (a study-material record) encrypted. Throws [ApiException] with a readable message.
  Future<void> download(Map<String, dynamic> m, {required String title}) async {
    final id = '${m['_id']}';
    if (_uid == null) throw ApiException('Please sign in again.');
    if (progress.value.containsKey(id)) return;
    if (await has(id)) return;
    _cancelled.remove(id);
    _setProgress(id, 0);

    final dir = await _dir();
    final fileName = '$id.bin';
    final out = File('${dir.path}${Platform.pathSeparator}$fileName.part');
    IOSink? sink;
    final client = http.Client();
    try {
      final req = http.Request('GET', Uri.parse('${ServerConfig.api}/student/downloads/$id/file'))
        ..headers['Authorization'] = 'Bearer ${Api.instance.token}';
      final res = await client.send(req).timeout(const Duration(seconds: 30));
      if (res.statusCode == 401) Api.instance.onUnauthorized?.call();
      if (res.statusCode >= 400) {
        String msg = 'Could not download this item.';
        try {
          msg = (jsonDecode(await res.stream.bytesToString()) as Map)['message'] as String? ?? msg;
        } catch (_) {}
        throw ApiException(msg, status: res.statusCode);
      }

      final nonce = List<int>.generate(16, (_) => Random.secure().nextInt(256));
      final key = await _key();
      final total = res.contentLength ?? (m['size'] as num?)?.toInt() ?? 0;
      var done = 0;
      final mime = res.headers['content-type'] ?? '';
      sink = out.openWrite();

      // Re-slice the network stream into fixed 1 MiB blocks so the key-stream offset stays easy to follow.
      final buf = BytesBuilder(copy: false);
      Future<void> flush(Uint8List data) async {
        final box = await _cipher.encrypt(data, secretKey: key, nonce: nonce, keyStreamIndex: done);
        sink!.add(box.cipherText);
        done += data.length;
        if (total > 0) _setProgress(id, (done / total).clamp(0, 1).toDouble());
      }

      await for (final part in res.stream) {
        if (_cancelled.contains(id)) throw ApiException('Download cancelled.');
        buf.add(part);
        while (buf.length >= _chunk) {
          final all = buf.takeBytes();
          await flush(Uint8List.sublistView(all, 0, _chunk));
          buf.add(Uint8List.sublistView(all, _chunk));
        }
      }
      if (buf.length > 0) await flush(buf.takeBytes());
      await sink.flush();
      await sink.close();
      sink = null;
      await out.rename('${dir.path}${Platform.pathSeparator}$fileName');

      final list = await items();
      list.removeWhere((e) => e['id'] == id);
      list.insert(0, {
        'id': id,
        'title': title,
        'type': m['type'] ?? 'pdf',
        'file': fileName,
        'nonce': base64.encode(nonce),
        'size': done,
        'mime': mime,
        'thumbnail': m['thumbnail'],
        'instructor': m['instructor'],
        'addedAt': DateTime.now().toIso8601String(),
      });
      await _saveIndex(list);
    } on TimeoutException {
      throw ApiException('The server is taking too long to respond. Please try again.');
    } on SocketException {
      throw ApiException('Cannot reach the server. Check your internet connection.');
    } on http.ClientException {
      throw ApiException('Cannot reach the server. Check your internet connection.');
    } catch (_) {
      try {
        await sink?.close();
      } catch (_) {}
      try {
        if (await out.exists()) await out.delete();
      } catch (_) {}
      rethrow;
    } finally {
      client.close();
      _cancelled.remove(id);
      _setProgress(id, null);
    }
  }

  Future<void> remove(String id) async {
    final list = await items();
    final e = list.where((x) => x['id'] == id).firstOrNull;
    if (e == null) return;
    try {
      final f = File('${(await _dir()).path}${Platform.pathSeparator}${e['file']}');
      if (await f.exists()) await f.delete();
    } catch (_) {}
    list.removeWhere((x) => x['id'] == id);
    await _saveIndex(list);
  }

  Future<int> totalBytes() async => (await items()).fold<int>(0, (s, e) => s + ((e['size'] as num?)?.toInt() ?? 0));

  // ---- reading back (always decrypted on the fly, never written out) -----------------------------------------

  Future<File> _fileOf(Map<String, dynamic> e) async => File('${(await _dir()).path}${Platform.pathSeparator}${e['file']}');

  /// Whole decrypted file in memory (PDFs). Large videos must use [videoUrl] instead.
  Future<Uint8List> readAll(Map<String, dynamic> e) async {
    final f = await _fileOf(e);
    final bytes = await f.readAsBytes();
    return _decrypt(bytes, e, 0);
  }

  Future<Uint8List> _decrypt(List<int> cipherText, Map<String, dynamic> e, int offset) async {
    final key = await _key();
    final nonce = base64.decode(e['nonce'] as String);
    final plain = await _cipher.decrypt(SecretBox(cipherText, nonce: nonce, mac: Mac.empty), secretKey: key, keyStreamIndex: offset);
    return Uint8List.fromList(plain);
  }

  HttpServer? _server;
  final Map<String, Map<String, dynamic>> _tokens = {};

  /// A one-off localhost address that streams the decrypted video to the player (supports seeking).
  Future<String> videoUrl(Map<String, dynamic> e) async {
    _server ??= await _start();
    final token = base64Url.encode(List<int>.generate(24, (_) => Random.secure().nextInt(256))).replaceAll('=', '');
    _tokens[token] = e;
    return 'http://127.0.0.1:${_server!.port}/v/$token';
  }

  void releaseVideo(String url) {
    final t = Uri.tryParse(url)?.pathSegments.lastOrNull;
    if (t != null) _tokens.remove(t);
  }

  Future<HttpServer> _start() async {
    final s = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    s.listen(_serve, onError: (_) {});
    return s;
  }

  Future<void> _serve(HttpRequest req) async {
    final res = req.response;
    try {
      final token = req.uri.pathSegments.length == 2 && req.uri.pathSegments.first == 'v' ? req.uri.pathSegments[1] : null;
      final e = token == null ? null : _tokens[token];
      if (e == null || _uid == null) {
        res.statusCode = HttpStatus.notFound;
        await res.close();
        return;
      }
      final f = await _fileOf(e);
      final len = await f.length();
      var start = 0;
      var end = len - 1;
      final range = req.headers.value(HttpHeaders.rangeHeader);
      if (range != null) {
        final m = RegExp(r'bytes=(\d*)-(\d*)').firstMatch(range);
        if (m != null) {
          if (m.group(1)!.isNotEmpty) start = int.parse(m.group(1)!);
          if (m.group(2)!.isNotEmpty) end = int.parse(m.group(2)!);
          if (m.group(1)!.isEmpty && m.group(2)!.isNotEmpty) {
            start = max(0, len - int.parse(m.group(2)!));
            end = len - 1;
          }
        }
        end = min(end, len - 1);
        if (start > end) {
          res.statusCode = HttpStatus.requestedRangeNotSatisfiable;
          res.headers.set(HttpHeaders.contentRangeHeader, 'bytes */$len');
          await res.close();
          return;
        }
        res.statusCode = HttpStatus.partialContent;
        res.headers.set(HttpHeaders.contentRangeHeader, 'bytes $start-$end/$len');
      }
      res.headers
        ..set(HttpHeaders.acceptRangesHeader, 'bytes')
        ..set(HttpHeaders.contentTypeHeader, (e['mime'] as String?)?.isNotEmpty == true ? e['mime'] as String : 'video/mp4')
        ..set(HttpHeaders.cacheControlHeader, 'no-store')
        ..contentLength = end - start + 1;

      if (req.method == 'HEAD') {
        await res.close();
        return;
      }
      final raf = await f.open();
      try {
        var pos = start;
        while (pos <= end) {
          final n = min(_chunk, end - pos + 1);
          await raf.setPosition(pos);
          final data = await raf.read(n);
          if (data.isEmpty) break;
          res.add(await _decrypt(data, e, pos));
          pos += data.length;
          await res.flush();
        }
      } finally {
        await raf.close();
      }
      await res.close();
    } catch (_) {
      try {
        await res.close();
      } catch (_) {}
    }
  }
}
