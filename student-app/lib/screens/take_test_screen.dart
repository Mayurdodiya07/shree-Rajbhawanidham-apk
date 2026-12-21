import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/screen_protection.dart';
import '../core/theme.dart';
import 'calculator_screen.dart';
import 'result_screen.dart';

const _kMarked = Color(0xFF7C3AED);

/// Timed test screen. Handles every auto-marked question type (single / multiple choice, true-false, fill in the blank,
/// match the following, passage / image / assertion based) and sections. When every section has its own time limit the
/// test runs section by section: a finished section cannot be reopened.
/// The time limit is kept by the SERVER (remainingSeconds from /start); answers are auto-saved every few seconds, so a
/// crash or lost connection never loses them, and after the deadline the server counts only answers saved in time.
class TakeTestScreen extends StatefulWidget {
  const TakeTestScreen({super.key, required this.test});
  final Map<String, dynamic> test;

  @override
  State<TakeTestScreen> createState() => _TakeTestScreenState();
}

class _TakeTestScreenState extends State<TakeTestScreen> {
  late final List<Map<String, dynamic>> _questions = (widget.test['questions'] as List).cast<Map<String, dynamic>>();
  late final List<Map<String, dynamic>> _sections = ((widget.test['sections'] as List?) ?? const []).cast<Map<String, dynamic>>();
  final Map<String, dynamic> _answers = {}; // question id -> int | List<int> | String | List<int?>
  final Map<String, TextEditingController> _ctrls = {};
  final Set<String> _marked = {};
  late final int _totalSeconds = ((widget.test['remainingSeconds'] as num?) ?? (widget.test['durationMinutes'] as num) * 60).toInt();
  late final bool _calculator = widget.test['allowCalculator'] == true;
  Timer? _saver;
  String _savedSig = '';
  bool _saveFailed = false;
  late final DateTime _endsAt = DateTime.now().add(Duration(seconds: _totalSeconds));
  late final bool _timed = _sections.length > 1 && _sections.every((s) => ((s['durationMinutes'] as num?) ?? 0) > 0);
  DateTime? _secEndsAt;
  Timer? _timer;
  int _left = 0;
  int _secLeft = 0;
  int _index = 0;
  int _sec = 0; // current section (matters for timed tests and for the section chips)
  bool _submitting = false;

  int _secOf(int i) => (_questions[i]['section'] as num?)?.toInt() ?? 0;
  int get _secCount => _sections.isEmpty ? 1 : _sections.length;
  int _secFirst(int s) => _questions.indexWhere((q) => ((q['section'] as num?)?.toInt() ?? 0) == s);
  int _secLast(int s) => _questions.lastIndexWhere((q) => ((q['section'] as num?)?.toInt() ?? 0) == s);
  bool _hasSection(int s) => _secFirst(s) >= 0;

  @override
  void initState() {
    super.initState();
    // resume: answers auto-saved earlier for this attempt (app restarted / connection lost)
    for (final a in ((widget.test['saved'] as List?) ?? const []).cast<Map<String, dynamic>>()) {
      final id = '${a['question']}';
      if (_questions.any((q) => q['_id'] == id)) _answers[id] = a['value'];
    }
    _savedSig = jsonEncode(_answers);
    _saver = Timer.periodic(const Duration(seconds: 5), (_) => _autoSave());
    _left = _totalSeconds;
    if (_timed) {
      _sec = _questions.isEmpty ? 0 : _secOf(0);
      _startSectionClock();
      _index = _secFirst(_sec).clamp(0, _questions.length - 1);
    }
    _timer = Timer.periodic(const Duration(seconds: 1), (_) => _tick());
  }

  void _startSectionClock() {
    final mins = ((_sections[_sec]['durationMinutes'] as num?) ?? 0).toInt();
    _secEndsAt = DateTime.now().add(Duration(minutes: mins));
    _secLeft = mins * 60;
  }

  void _tick() {
    final left = _endsAt.difference(DateTime.now()).inSeconds;
    if (left <= 0) {
      _timer?.cancel();
      setState(() => _left = 0);
      _submit(auto: true);
      return;
    }
    var secLeft = _secLeft;
    if (_timed && _secEndsAt != null) {
      secLeft = _secEndsAt!.difference(DateTime.now()).inSeconds;
      if (secLeft <= 0) {
        final next = _nextSection(_sec);
        if (next == null) {
          _timer?.cancel();
          _submit(auto: true);
          return;
        }
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('sectionTimeUp'))));
        _enterSection(next);
        return;
      }
    }
    setState(() {
      _left = left;
      _secLeft = secLeft;
    });
  }

  int? _nextSection(int from) {
    for (var s = from + 1; s < _secCount; s++) {
      if (_hasSection(s)) return s;
    }
    return null;
  }

  void _enterSection(int s) {
    setState(() {
      _sec = s;
      _index = _secFirst(s);
      if (_timed) _startSectionClock();
    });
  }

  /// Sends the answers to the server when they changed since the last save.
  Future<void> _autoSave() async {
    if (_submitting) return;
    final sig = jsonEncode(_answers);
    if (sig == _savedSig) return;
    try {
      await Api.instance.post('/student/tests/${widget.test['_id']}/save', {'answers': _answerList()});
      _savedSig = sig;
      if (_saveFailed && mounted) setState(() => _saveFailed = false);
    } on ApiException {
      if (!_saveFailed && mounted) setState(() => _saveFailed = true); // kept on the phone; sent again in 5 s
    }
  }

  List<Map<String, dynamic>> _answerList() => [
        for (final e in _answers.entries)
          if (_isAnswered(e.key)) {'question': e.key, 'value': e.value},
      ];

  @override
  void dispose() {
    _saver?.cancel();
    _timer?.cancel();
    for (final c in _ctrls.values) {
      c.dispose();
    }
    super.dispose();
  }

  String _clockOf(int sec) {
    final m = (sec ~/ 60).toString().padLeft(2, '0');
    final s = (sec % 60).toString().padLeft(2, '0');
    return '$m:$s';
  }

  bool _isAnswered(String id) {
    final v = _answers[id];
    if (v == null) return false;
    if (v is String) return v.trim().isNotEmpty;
    if (v is List) return v.any((e) => e != null);
    return true;
  }

  int get _answeredCount => _questions.where((q) => _isAnswered(q['_id'] as String)).length;

  Future<void> _submit({bool auto = false}) async {
    if (_submitting) return;
    if (!auto) {
      final unanswered = _questions.length - _answeredCount;
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(tr('submitTestQ')),
          content: Text([
            if (unanswered > 0) tr('unansweredN', {'n': '$unanswered'}),
            if (_marked.isNotEmpty) tr('markedN', {'n': '${_marked.length}'}),
            tr('cannotChange'),
          ].join('\n')),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('keepGoing'))),
            FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(100, 42)), onPressed: () => Navigator.pop(ctx, true), child: Text(tr('submit'))),
          ],
        ),
      );
      if (ok != true) return;
    }
    setState(() => _submitting = true);
    _timer?.cancel();
    try {
      final res = await Api.instance.post('/student/tests/${widget.test['_id']}/submit', {
        'answers': _answerList(),
        'timeTakenSeconds': _totalSeconds - _left,
      });
      _saver?.cancel();
      if (!mounted) return;
      final id = (res['data'] as Map<String, dynamic>)['_id'] as String;
      Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => SecureScreen(child: ResultScreen(attemptId: id, justFinished: true))));
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
      // already received (e.g. the first submit got through but its answer was lost): show that result
      final stored = e.details is Map ? (e.details as Map)['attemptId'] : null;
      if (e.status == 409 && stored != null) {
        _saver?.cancel();
        Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => SecureScreen(child: ResultScreen(attemptId: '$stored', justFinished: true))));
        return;
      }
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.isNetwork && auto ? tr('submitRetrying') : e.message)));
      if (e.status == 409) {
        Navigator.of(context).pop();
      } else if (e.isNetwork && auto) {
        Future.delayed(const Duration(seconds: 8), () => mounted ? _submit(auto: true) : null); // time is up: keep trying
      }
    }
  }

  Future<bool> _confirmLeave() async {
    final leave = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('leaveTestQ')),
        content: Text(tr('leaveTestMsg')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('stay'))),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('leave'), style: const TextStyle(color: Colors.red))),
        ],
      ),
    );
    return leave == true;
  }

  Future<void> _goNext() async {
    final last = _secLast(_sec);
    if (_timed && _index == last) {
      final next = _nextSection(_sec);
      if (next == null) return;
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(tr('moveSectionQ')),
          content: Text(tr('moveSectionMsg')),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('stay'))),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('nextSection'))),
          ],
        ),
      );
      if (ok == true) _enterSection(next);
      return;
    }
    setState(() {
      _index++;
      if (!_timed) _sec = _secOf(_index);
    });
  }

  void _goPrev() => setState(() {
        _index--;
        if (!_timed) _sec = _secOf(_index);
      });

  bool get _atLastQuestion => _timed ? (_nextSection(_sec) == null && _index == _secLast(_sec)) : _index == _questions.length - 1;
  bool get _canGoBack => _timed ? _index > _secFirst(_sec) : _index > 0;

  void _palette() {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(tr('questionPalette'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
            const SizedBox(height: 8),
            Wrap(spacing: 14, runSpacing: 4, children: [
              _legend(kBrand, tr('answered'), filled: true),
              _legend(_kMarked, tr('markedForReview')),
              _legend(kLine, tr('notAnswered')),
            ]),
            const SizedBox(height: 12),
            Flexible(
              child: SingleChildScrollView(
                child: Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    for (var i = 0; i < _questions.length; i++)
                      if (!_timed || _secOf(i) == _sec)
                        _paletteCell(i, () {
                          setState(() {
                            _index = i;
                            if (!_timed) _sec = _secOf(i);
                          });
                          Navigator.pop(ctx);
                        }),
                  ],
                ),
              ),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _legend(Color c, String label, {bool filled = false}) => Row(mainAxisSize: MainAxisSize.min, children: [
        Container(width: 14, height: 14, decoration: BoxDecoration(color: filled ? c : kSurface, border: Border.all(color: c, width: 2), borderRadius: BorderRadius.circular(4))),
        const SizedBox(width: 5),
        Text(label, style: TextStyle(fontSize: 12, color: kMuted)),
      ]);

  Widget _paletteCell(int i, VoidCallback onTap) {
    final id = _questions[i]['_id'] as String;
    final answered = _isAnswered(id);
    final marked = _marked.contains(id);
    final current = i == _index;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(10),
      child: Stack(clipBehavior: Clip.none, children: [
        Container(
          width: 44,
          height: 44,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: answered ? kBrand : kSurface,
            border: Border.all(color: current ? kOrange : (marked ? _kMarked : kLine), width: current || marked ? 2.5 : 1),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Text('${i + 1}', style: TextStyle(fontWeight: FontWeight.w700, color: answered ? Colors.white : kInk)),
        ),
        if (marked) Positioned(right: -3, top: -3, child: Container(width: 12, height: 12, decoration: BoxDecoration(color: _kMarked, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 1.5)))),
      ]),
    );
  }

  /* ---------- answer widgets ---------- */

  Widget _optionTile({required bool selected, required String letter, required String text, required VoidCallback onTap, bool square = false}) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
            decoration: BoxDecoration(
              color: selected ? kPeachSoft : kSurface,
              border: Border.all(color: selected ? kOrange : kLine, width: selected ? 2 : 1),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Row(children: [
              square
                  ? Icon(selected ? Icons.check_box : Icons.check_box_outline_blank, color: selected ? kBrand : kMuted)
                  : CircleAvatar(
                      radius: 14,
                      backgroundColor: selected ? kBrand : kTintSlate,
                      child: Text(letter, style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: selected ? Colors.white : kInk)),
                    ),
              const SizedBox(width: 12),
              Expanded(child: Text(text, style: const TextStyle(fontSize: 15.5, height: 1.35))),
            ]),
          ),
        ),
      );

  List<Widget> _answerArea(Map<String, dynamic> q) {
    final id = q['_id'] as String;
    final type = (q['type'] as String?) ?? 'mcq';
    if (type == 'fill') {
      final c = _ctrls.putIfAbsent(id, () => TextEditingController(text: (_answers[id] as String?) ?? ''));
      return [
        TextField(
          controller: c,
          decoration: InputDecoration(labelText: tr('typeAnswer'), border: const OutlineInputBorder()),
          onChanged: (v) => setState(() => v.trim().isEmpty ? _answers.remove(id) : _answers[id] = v),
        ),
      ];
    }
    if (type == 'match') {
      final lefts = (q['lefts'] as List).cast<Map<String, dynamic>>();
      final rights = (q['rights'] as List).cast<Map<String, dynamic>>();
      final cur = List<int?>.from((_answers[id] as List?) ?? List<int?>.filled(lefts.length, null));
      return [
        Text(tr('matchHint'), style: TextStyle(color: kMuted, fontSize: 13)),
        const SizedBox(height: 8),
        for (var i = 0; i < lefts.length; i++)
          Container(
            margin: const EdgeInsets.only(bottom: 10),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(color: kSurface, border: Border.all(color: kLine), borderRadius: BorderRadius.circular(12)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${i + 1}. ${loc(lefts[i])}', style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5)),
              const SizedBox(height: 6),
              DropdownButton<int>(
                isExpanded: true,
                value: cur[i],
                hint: Text(tr('selectMatch')),
                items: [for (final r in rights) DropdownMenuItem<int>(value: (r['id'] as num).toInt(), child: Text(loc(r['text']), overflow: TextOverflow.ellipsis))],
                onChanged: (v) => setState(() {
                  cur[i] = v;
                  _answers[id] = cur;
                }),
              ),
            ]),
          ),
      ];
    }
    final options = (q['options'] as List).cast<Map<String, dynamic>>();
    if (type == 'multi') {
      final sel = Set<int>.from(((_answers[id] as List?) ?? const []).cast<int>());
      return [
        Text(tr('chooseAll'), style: TextStyle(color: kMuted, fontSize: 13)),
        const SizedBox(height: 8),
        for (var k = 0; k < options.length; k++)
          _optionTile(
            selected: sel.contains((options[k]['i'] as num).toInt()),
            letter: String.fromCharCode(65 + k),
            text: loc(options[k]),
            square: true,
            onTap: () => setState(() {
              final i = (options[k]['i'] as num).toInt();
              sel.contains(i) ? sel.remove(i) : sel.add(i);
              if (sel.isEmpty) {
                _answers.remove(id);
              } else {
                _answers[id] = sel.toList()..sort();
              }
            }),
          ),
      ];
    }
    return [
      for (var k = 0; k < options.length; k++)
        _optionTile(
          selected: _answers[id] == (options[k]['i'] as num).toInt(),
          letter: String.fromCharCode(65 + k),
          text: loc(options[k]),
          onTap: () => setState(() => _answers[id] = (options[k]['i'] as num).toInt()),
        ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final q = _questions[_index];
    final id = q['_id'] as String;
    final low = (_timed ? _secLeft : _left) <= 60;
    final marked = _marked.contains(id);
    final passage = loc(q['passage']);
    final image = (q['image'] as String?) ?? '';
    final marks = q['marks'] as num?;
    final neg = q['negative'] as num?;
    final inSection = _timed ? _secLast(_sec) - _secFirst(_sec) + 1 : _questions.length;
    final posInSection = _timed ? _index - _secFirst(_sec) + 1 : _index + 1;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop || _submitting) return;
        final navigator = Navigator.of(context);
        if (await _confirmLeave()) navigator.pop();
      },
      child: Scaffold(
        appBar: AppBar(
          automaticallyImplyLeading: false,
          title: Text(loc(widget.test['title']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          actions: [
            if (_saveFailed) Tooltip(message: tr('notSavedYet'), child: const Padding(padding: EdgeInsets.only(right: 4), child: Icon(Icons.cloud_off_rounded, size: 20))),
            if (_calculator) IconButton(tooltip: tr('calculator'), onPressed: () => showTestCalculator(context), icon: const Icon(Icons.calculate_outlined)),
            Container(
              margin: const EdgeInsets.only(right: 12),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              decoration: BoxDecoration(color: low ? Colors.red : Colors.white24, borderRadius: BorderRadius.circular(20)),
              child: Row(mainAxisSize: MainAxisSize.min, children: [
                const Icon(Icons.timer_outlined, size: 17, color: Colors.white),
                const SizedBox(width: 5),
                Text(_clockOf(_timed ? _secLeft : _left), style: const TextStyle(fontWeight: FontWeight.w800, fontFeatures: [FontFeature.tabularFigures()])),
              ]),
            ),
          ],
        ),
        body: Column(
          children: [
            if (_sections.length > 1)
              SizedBox(
                height: 44,
                child: ListView(
                  scrollDirection: Axis.horizontal,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
                  children: [
                    for (var s = 0; s < _sections.length; s++)
                      if (_hasSection(s))
                        Padding(
                          padding: const EdgeInsets.only(right: 6),
                          child: ChoiceChip(
                            visualDensity: VisualDensity.compact,
                            label: Text(loc(_sections[s]['name']).isEmpty ? '${tr('sectionLabel')} ${s + 1}' : loc(_sections[s]['name'])),
                            selected: _sec == s,
                            selectedColor: kPeachStrong,
                            onSelected: _timed ? null : (_) => setState(() {
                              _sec = s;
                              _index = _secFirst(s);
                            }),
                          ),
                        ),
                  ],
                ),
              ),
            LinearProgressIndicator(value: posInSection / inSection, minHeight: 4, color: kOrange, backgroundColor: kPeachStrong),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  Row(children: [
                    Text(tr('questionOf', {'a': '${_index + 1}', 'b': '${_questions.length}'}), style: TextStyle(color: kMuted, fontWeight: FontWeight.w600)),
                    if (marks != null) Padding(padding: const EdgeInsets.only(left: 10), child: Text(tr('marksInfo', {'m': fmtNum(marks), 'n': fmtNum(neg ?? 0)}), style: const TextStyle(color: kBrand, fontSize: 12, fontWeight: FontWeight.w800))),
                    const Spacer(),
                    TextButton.icon(onPressed: _palette, icon: const Icon(Icons.grid_view, size: 18), label: Text(tr('doneOf', {'a': '$_answeredCount', 'b': '${_questions.length}'}))),
                  ]),
                  const SizedBox(height: 6),
                  if (passage.isNotEmpty)
                    Container(
                      width: double.infinity,
                      margin: const EdgeInsets.only(bottom: 12),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(10)),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(tr('passageLabel'), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kMuted)),
                        const SizedBox(height: 4),
                        Text(passage, style: const TextStyle(height: 1.45)),
                      ]),
                    ),
                  Text(loc(q['question']), style: TextStyle(fontSize: 17, height: 1.45, fontWeight: FontWeight.w600, color: kInk)),
                  if (image.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 12),
                      child: ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.network(resolveUrl(image), errorBuilder: (_, _, _) => const SizedBox.shrink())),
                    ),
                  const SizedBox(height: 18),
                  ..._answerArea(q),
                  Row(children: [
                    TextButton.icon(
                      onPressed: () => setState(() => marked ? _marked.remove(id) : _marked.add(id)),
                      icon: Icon(marked ? Icons.bookmark : Icons.bookmark_border, size: 19, color: _kMarked),
                      label: Text(marked ? tr('unmark') : tr('markForReview'), style: const TextStyle(color: _kMarked, fontWeight: FontWeight.w700)),
                    ),
                    const Spacer(),
                    if (_isAnswered(id))
                      TextButton(
                        onPressed: () => setState(() {
                          _answers.remove(id);
                          _ctrls[id]?.clear();
                        }),
                        child: Text(tr('clearAnswer')),
                      ),
                  ]),
                ],
              ),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                child: Row(children: [
                  OutlinedButton(onPressed: _canGoBack ? _goPrev : null, style: OutlinedButton.styleFrom(minimumSize: const Size(56, 48)), child: const Icon(Icons.arrow_back)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _atLastQuestion
                        ? FilledButton(onPressed: _submitting ? null : _submit, child: _submitting ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white)) : Text(tr('submitTest'), style: const TextStyle(fontWeight: FontWeight.w800)))
                        : FilledButton(onPressed: _goNext, child: Text(_timed && _index == _secLast(_sec) ? tr('nextSection') : tr('next'), style: const TextStyle(fontWeight: FontWeight.w800))),
                  ),
                  const SizedBox(width: 10),
                  OutlinedButton(onPressed: _submitting ? null : _submit, style: OutlinedButton.styleFrom(minimumSize: const Size(56, 48)), child: Text(tr('finish'))),
                ]),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
