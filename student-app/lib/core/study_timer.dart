import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'i18n.dart';
import 'outbox.dart';
import 'prefs.dart';
import 'reminders.dart';

/// Study timer + Pomodoro, based on the wall clock (keeps counting while the screen is closed or the app is killed).
/// Finished study time is sent to the server as a study session (queued offline), which feeds study hours + streak.
class StudyTimer extends ChangeNotifier {
  StudyTimer._();
  static final StudyTimer instance = StudyTimer._();
  static const _k = 'study_timer_v1';
  static const _phaseAlarm = 900002;

  // configuration (minutes)
  int studyMin = 25;
  int shortMin = 5;
  int longMin = 15;
  int cyclesBeforeLong = 4;

  String mode = 'timer'; // timer | pomodoro
  String phase = 'idle'; // idle | running | paused  (timer)  /  study | short | long (pomodoro, with running/paused)
  bool running = false;
  String label = '';
  String? subjectId;

  DateTime? _segmentStart; // when the current running segment started
  DateTime? _sessionStart; // first start of the current study session (for the server record)
  int _accumulated = 0; // seconds counted before the current segment (pauses)
  String pomoPhase = 'study';
  int completedCycles = 0;
  Timer? _tick;

  int get elapsed => _accumulated + (running && _segmentStart != null ? DateTime.now().difference(_segmentStart!).inSeconds : 0);
  int get phaseLength => (pomoPhase == 'study' ? studyMin : pomoPhase == 'short' ? shortMin : longMin) * 60;
  int get remaining => (phaseLength - elapsed).clamp(0, phaseLength);
  bool get active => running || _accumulated > 0;

  Future<void> restore() async {
    final p = await SharedPreferences.getInstance();
    final raw = p.getString(_k);
    if (raw == null) return;
    try {
      final j = jsonDecode(raw) as Map<String, dynamic>;
      studyMin = j['studyMin'] ?? 25;
      shortMin = j['shortMin'] ?? 5;
      longMin = j['longMin'] ?? 15;
      cyclesBeforeLong = j['cycles'] ?? 4;
      mode = j['mode'] ?? 'timer';
      running = j['running'] == true;
      label = j['label'] ?? '';
      subjectId = j['subject'];
      _segmentStart = j['segmentStart'] == null ? null : DateTime.parse(j['segmentStart']);
      _sessionStart = j['sessionStart'] == null ? null : DateTime.parse(j['sessionStart']);
      _accumulated = j['acc'] ?? 0;
      pomoPhase = j['pomoPhase'] ?? 'study';
      completedCycles = j['cycles_done'] ?? 0;
      if (running) _startTicker();
    } catch (_) {}
  }

  Future<void> _persist() async {
    final p = await SharedPreferences.getInstance();
    await p.setString(_k, jsonEncode({
      'studyMin': studyMin, 'shortMin': shortMin, 'longMin': longMin, 'cycles': cyclesBeforeLong, 'mode': mode, 'running': running,
      'label': label, 'subject': subjectId, 'segmentStart': _segmentStart?.toIso8601String(), 'sessionStart': _sessionStart?.toIso8601String(),
      'acc': _accumulated, 'pomoPhase': pomoPhase, 'cycles_done': completedCycles,
    }));
    notifyListeners();
  }

  void _startTicker() {
    _tick?.cancel();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mode == 'pomodoro' && running && remaining <= 0) {
        _phaseDone();
      } else {
        notifyListeners();
      }
    });
  }

  void setMode(String m) {
    if (active) return; // finish the running session first
    mode = m;
    pomoPhase = 'study';
    _persist();
  }

  void configure({int? study, int? short, int? long, int? cycles}) {
    studyMin = (study ?? studyMin).clamp(5, 120);
    shortMin = (short ?? shortMin).clamp(1, 30);
    longMin = (long ?? longMin).clamp(5, 60);
    cyclesBeforeLong = (cycles ?? cyclesBeforeLong).clamp(2, 8);
    _persist();
  }

  void start() {
    if (running) return;
    _segmentStart = DateTime.now();
    if (pomoPhase == 'study' || mode == 'timer') _sessionStart ??= _segmentStart;
    running = true;
    _startTicker();
    _alarmPhaseEnd();
    _persist();
  }

  void pause() {
    if (!running) return;
    _accumulated = elapsed;
    running = false;
    _segmentStart = null;
    _tick?.cancel();
    Reminders.cancelId(_phaseAlarm);
    _persist();
  }

  /// Ends the session; study time of 1 minute or more is recorded.
  Future<int> stop() async {
    final secs = (mode == 'timer' || pomoPhase == 'study') ? elapsed : 0;
    final started = _sessionStart;
    _reset();
    if (secs >= 60 && started != null) await _record(started, secs);
    await _persist();
    return secs;
  }

  void _reset() {
    running = false;
    _segmentStart = null;
    _sessionStart = null;
    _accumulated = 0;
    _tick?.cancel();
    Reminders.cancelId(_phaseAlarm);
    if (mode == 'pomodoro') {
      pomoPhase = 'study';
      completedCycles = 0;
    }
  }

  /// Pomodoro phase finished on time: record a study phase, move to the next phase (paused until started).
  Future<void> _phaseDone() async {
    final wasStudy = pomoPhase == 'study';
    final started = _sessionStart;
    final secs = phaseLength;
    running = false;
    _segmentStart = null;
    _accumulated = 0;
    _tick?.cancel();
    if (wasStudy) {
      completedCycles += 1;
      pomoPhase = completedCycles % cyclesBeforeLong == 0 ? 'long' : 'short';
      _sessionStart = null;
      if (started != null) await _record(started, secs);
    } else {
      pomoPhase = 'study';
    }
    await _persist();
  }

  void skipPhase() {
    if (mode != 'pomodoro') return;
    if (pomoPhase == 'study') {
      stop();
      return;
    }
    running = false;
    _accumulated = 0;
    _segmentStart = null;
    pomoPhase = 'study';
    Reminders.cancelId(_phaseAlarm);
    _persist();
  }

  void _alarmPhaseEnd() {
    if (mode != 'pomodoro') return;
    final at = DateTime.now().add(Duration(seconds: remaining));
    Reminders.scheduleOnce(_phaseAlarm, at, pomoPhase == 'study' ? tr('pomoStudyDone') : tr('pomoBreakDone'), tr('pomoNext'), {'route': 'timer'});
  }

  Future<void> _record(DateTime started, int secs) async {
    final end = started.add(Duration(seconds: secs)).isAfter(DateTime.now()) ? DateTime.now() : started.add(Duration(seconds: secs));
    final realStart = end.subtract(Duration(seconds: secs));
    try {
      await Outbox.instance.send('study', 'POST', '/student/study/sessions', {
        'clientId': newClientId(),
        'startedAt': realStart.toUtc().toIso8601String(),
        'endedAt': end.toUtc().toIso8601String(),
        'seconds': secs,
        'mode': mode,
        if (subjectId != null) 'subject': subjectId,
        if (label.trim().isNotEmpty) 'label': label.trim(),
      });
    } catch (e) {
      debugPrint('Study session not saved: $e');
    }
  }

  void setLabel(String v, String? subject) {
    label = v;
    subjectId = subject;
    _persist();
  }

  /// Sign out: a running timer of one student never continues for the next one.
  Future<void> clear() async {
    _reset();
    label = '';
    subjectId = null;
    final p = await SharedPreferences.getInstance();
    await p.remove(_k);
    notifyListeners();
  }
}
