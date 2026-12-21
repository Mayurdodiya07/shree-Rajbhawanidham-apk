import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path_provider/path_provider.dart';

import 'api.dart';
import 'prefs.dart';
import 'session.dart';

/// Personal notes, saved on the phone first (work fully offline) and synced with the server.
///
/// Each note: id (local), serverId, title, body, subject {_id,name}, topic {_id,name}, important, bookmarked,
/// updatedAt (local edit time), serverUpdatedAt (version last seen from the server), dirty, deleted.
/// Conflict (edited on two phones): the server copy is kept AND the local text is saved as a "conflict copy", so
/// nothing a student typed is ever lost.
class NotesStore extends ChangeNotifier {
  NotesStore._();
  static final NotesStore instance = NotesStore._();

  final List<Map<String, dynamic>> _notes = [];
  String? _lastSync;
  bool _loaded = false;
  bool syncing = false;
  String? lastError;

  List<Map<String, dynamic>> get notes => _notes.where((n) => n['deleted'] != true).toList()..sort((a, b) => '${b['updatedAt']}'.compareTo('${a['updatedAt']}'));
  int get unsynced => _notes.where((n) => n['dirty'] == true).length;

  /// one file per student account: another student signing in on the same phone never sees these notes
  String? _owner;
  Future<File> _file() async => File('${(await getApplicationDocumentsDirectory()).path}/notes_v1_${_owner ?? 'none'}.json');

  Future<void> load() async {
    final uid = Session.instance.user?['_id'] as String?;
    if (_loaded && uid == _owner) return;
    _owner = uid;
    _notes.clear();
    _lastSync = null;
    try {
      final f = await _file();
      if (await f.exists()) {
        final j = jsonDecode(await f.readAsString()) as Map<String, dynamic>;
        _notes
          ..clear()
          ..addAll((j['notes'] as List).cast<Map<String, dynamic>>());
        _lastSync = j['lastSync'] as String?;
      }
    } catch (e) {
      debugPrint('Notes could not be read: $e');
    }
    _loaded = true;
    notifyListeners();
  }

  Future<void> _persist() async {
    final f = await _file();
    await f.writeAsString(jsonEncode({'notes': _notes, 'lastSync': _lastSync}));
    notifyListeners();
  }

  Map<String, dynamic>? byId(String id) => _notes.cast<Map<String, dynamic>?>().firstWhere((n) => n!['id'] == id, orElse: () => null);

  Future<Map<String, dynamic>> save({String? id, required String title, required String body, Map<String, dynamic>? subject, Map<String, dynamic>? topic, bool? important, bool? bookmarked}) async {
    await load();
    final now = DateTime.now().toUtc().toIso8601String();
    var n = id == null ? null : byId(id);
    if (n == null) {
      n = {'id': newClientId(), 'serverId': null, 'createdAt': now, 'important': false, 'bookmarked': false};
      _notes.add(n);
    }
    n
      ..['title'] = title.trim()
      ..['body'] = body
      ..['subject'] = subject
      ..['topic'] = topic
      ..['updatedAt'] = now
      ..['dirty'] = true;
    if (important != null) n['important'] = important;
    if (bookmarked != null) n['bookmarked'] = bookmarked;
    await _persist();
    unawaited(sync());
    return n;
  }

  Future<void> toggle(String id, String field) async {
    final n = byId(id);
    if (n == null) return;
    n[field] = !(n[field] == true);
    n['updatedAt'] = DateTime.now().toUtc().toIso8601String();
    n['dirty'] = true;
    await _persist();
    unawaited(sync());
  }

  Future<void> remove(String id) async {
    final n = byId(id);
    if (n == null) return;
    if (n['serverId'] == null) {
      _notes.remove(n); // never reached the server
    } else {
      n['deleted'] = true;
      n['dirty'] = true;
    }
    await _persist();
    unawaited(sync());
  }

  Map<String, dynamic> _payload(Map<String, dynamic> n) => {
        'title': n['title'] ?? '',
        'body': n['body'] ?? '',
        'subject': (n['subject'] as Map?)?['_id'],
        'topic': (n['topic'] as Map?)?['_id'],
        'important': n['important'] == true,
        'bookmarked': n['bookmarked'] == true,
      };

  Map<String, dynamic> _fromServer(Map<String, dynamic> s, {String? localId}) => {
        'id': localId ?? (s['clientId'] as String?) ?? s['_id'],
        'serverId': s['_id'],
        'title': s['title'] ?? '',
        'body': s['body'] ?? '',
        'subject': s['subject'] is Map ? {'_id': s['subject']['_id'], 'name': s['subject']['name']} : null,
        'topic': s['topic'] is Map ? {'_id': s['topic']['_id'], 'name': s['topic']['name']} : null,
        'important': s['important'] == true,
        'bookmarked': s['bookmarked'] == true,
        'createdAt': s['createdAt'],
        'updatedAt': s['updatedAt'],
        'serverUpdatedAt': s['updatedAt'],
        'dirty': false,
      };

  /// Push local changes, then pull what changed on the server since the last sync.
  Future<void> sync() async {
    await load();
    if (syncing) return;
    syncing = true;
    lastError = null;
    notifyListeners();
    try {
      for (final n in _notes.where((x) => x['dirty'] == true).toList()) {
        if (n['deleted'] == true) {
          if (n['serverId'] != null) await Api.instance.delete('/student/notes/${n['serverId']}');
          _notes.remove(n);
          continue;
        }
        if (n['serverId'] == null) {
          final res = await Api.instance.post('/student/notes', {..._payload(n), 'clientId': n['id']});
          final s = res['data'] as Map<String, dynamic>;
          n
            ..['serverId'] = s['_id']
            ..['serverUpdatedAt'] = s['updatedAt']
            ..['dirty'] = false;
          continue;
        }
        try {
          final res = await Api.instance.put('/student/notes/${n['serverId']}', {..._payload(n), 'baseUpdatedAt': n['serverUpdatedAt']});
          final s = res['data'] as Map<String, dynamic>;
          n
            ..['serverUpdatedAt'] = s['updatedAt']
            ..['dirty'] = false;
        } on ApiException catch (e) {
          if (e.status == 409 && e.details is Map && e.details['server'] is Map) {
            // keep both versions: server copy replaces this note, the local text becomes a new note
            final server = (e.details['server'] as Map).cast<String, dynamic>();
            final copy = {...n, 'id': newClientId(), 'serverId': null, 'title': '${n['title'] ?? ''} (conflict copy)'.trim(), 'dirty': true};
            final i = _notes.indexOf(n);
            _notes[i] = _fromServer(server, localId: n['id'] as String);
            _notes.add(copy);
          } else if (e.status == 404) {
            n['serverId'] = null; // deleted on another phone: upload again as a new note
          } else {
            rethrow;
          }
        }
      }
      final started = DateTime.now().toUtc().toIso8601String();
      final res = await Api.instance.get('/student/notes', query: _lastSync == null ? null : {'since': _lastSync});
      for (final s in (res['data'] as List).cast<Map<String, dynamic>>()) {
        final i = _notes.indexWhere((x) => x['serverId'] == s['_id'] || (s['clientId'] != null && x['id'] == s['clientId']));
        if (s['deletedAt'] != null) {
          if (i >= 0 && _notes[i]['dirty'] != true) _notes.removeAt(i);
          continue;
        }
        if (i < 0) {
          _notes.add(_fromServer(s));
        } else if (_notes[i]['dirty'] != true) {
          _notes[i] = _fromServer(s, localId: _notes[i]['id'] as String);
        }
      }
      _lastSync = (res['serverTime'] as String?) ?? started;
    } on ApiException catch (e) {
      lastError = e.isNetwork ? null : e.message; // offline is normal: changes stay on the phone
    } catch (e) {
      lastError = '$e';
    } finally {
      syncing = false;
      await _persist();
    }
  }

  /// Sign out: forget the notes in memory (the file of that account stays, so unsynced notes are not lost).
  void reset() {
    _notes.clear();
    _lastSync = null;
    _loaded = false;
    _owner = null;
    notifyListeners();
  }
}
