import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:pdfx/pdfx.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/screen_protection.dart';
import '../core/theme.dart';
import 'calculator_screen.dart';
import 'result_screen.dart';
import 'take_test_screen.dart';

const _letters = ['A', 'B', 'C', 'D', 'E', 'F'];

/// The right exam screen for a started test: original-paper tests get the paper + answer sheet, others the normal one.
/// Every exam screen blocks screenshots / screen recording while it is open (SecureScreen).
Widget testScreenFor(Map<String, dynamic> data) => SecureScreen(child: data['format'] == 'document' ? DocumentTestScreen(test: data) : TakeTestScreen(test: data));

bool _isPdf(Map<String, dynamic> f) => '${f['mime']}'.contains('pdf') || '${f['name']}'.toLowerCase().endsWith('.pdf');
bool _isImage(Map<String, dynamic> f) => '${f['mime']}'.startsWith('image/') || RegExp(r'\.(png|jpe?g|webp|gif)$', caseSensitive: false).hasMatch('${f['name']}');

/// One protected file (paper / key / solution), downloaded with the student's token and shown inside the app.
/// The server decides whether this student may see it right now.
class ProtectedFileView extends StatefulWidget {
  const ProtectedFileView({super.key, required this.testId, required this.group, required this.file});
  final String testId;
  final String group; // paper | key | solution | extra
  final Map<String, dynamic> file; // {index, name, mime}

  @override
  State<ProtectedFileView> createState() => _ProtectedFileViewState();
}

class _ProtectedFileViewState extends State<ProtectedFileView> {
  Uint8List? _bytes;
  String? _error;
  PdfControllerPinch? _pdf;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final b = await Api.instance.getBytes('/student/tests/${widget.testId}/files/${widget.group}/${widget.file['index']}');
      if (!mounted) return;
      setState(() {
        _bytes = b;
        if (_isPdf(widget.file)) _pdf = PdfControllerPinch(document: PdfDocument.openData(b));
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  @override
  void dispose() {
    _pdf?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: kMuted)),
            const SizedBox(height: 10),
            OutlinedButton(onPressed: _load, child: Text(tr('tryAgain'))),
          ]),
        ),
      );
    }
    if (_bytes == null) return const Center(child: CircularProgressIndicator(color: kBrand));
    if (_pdf != null) {
      return Stack(children: [
        PdfViewPinch(
          controller: _pdf!,
          builders: PdfViewPinchBuilders<DefaultBuilderOptions>(
            options: const DefaultBuilderOptions(),
            documentLoaderBuilder: (_) => const Center(child: CircularProgressIndicator(color: kBrand)),
            pageLoaderBuilder: (_) => const Center(child: CircularProgressIndicator(color: kBrand)),
            errorBuilder: (_, _) => Center(child: Text(tr('dlOpenFailed'))),
          ),
        ),
        Positioned(
          right: 8,
          top: 8,
          child: PdfPageNumber(
            controller: _pdf!,
            builder: (_, state, page, pages) => state == PdfLoadingState.success
                ? Container(
                    padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(color: Colors.black54, borderRadius: BorderRadius.circular(10)),
                    child: Text('$page / ${pages ?? '-'}', style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700)),
                  )
                : const SizedBox.shrink(),
          ),
        ),
      ]);
    }
    if (_isImage(widget.file)) {
      return InteractiveViewer(maxScale: 6, child: Center(child: Image.memory(_bytes!, fit: BoxFit.contain)));
    }
    return Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(tr('fileNotViewable'), textAlign: TextAlign.center, style: TextStyle(color: kMuted))));
  }
}

/// Several files of one group (e.g. paper page photos) with chips to switch between them
class ProtectedFilesView extends StatefulWidget {
  const ProtectedFilesView({super.key, required this.testId, required this.group, required this.files});
  final String testId;
  final String group;
  final List<Map<String, dynamic>> files;

  @override
  State<ProtectedFilesView> createState() => _ProtectedFilesViewState();
}

class _ProtectedFilesViewState extends State<ProtectedFilesView> {
  int _i = 0;

  @override
  Widget build(BuildContext context) {
    if (widget.files.isEmpty) return Center(child: Text(tr('noFileUploaded'), style: TextStyle(color: kMuted)));
    return Column(children: [
      if (widget.files.length > 1)
        SizedBox(
          height: 40,
          child: ListView.separated(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
            itemCount: widget.files.length,
            separatorBuilder: (_, _) => const SizedBox(width: 6),
            itemBuilder: (_, i) => ChoiceChip(
              label: Text('${i + 1}'),
              selected: i == _i,
              onSelected: (_) => setState(() => _i = i),
              selectedColor: kBrand,
              labelStyle: TextStyle(color: i == _i ? Colors.white : kInk, fontWeight: FontWeight.w700),
            ),
          ),
        ),
      Expanded(child: ProtectedFileView(key: ValueKey('${widget.group}-$_i'), testId: widget.testId, group: widget.group, file: widget.files[_i])),
    ]);
  }
}

/// Full-screen viewer (used on the result screen for the paper, answer key and solutions)
Future<void> openProtectedFiles(BuildContext context, {required String testId, required String group, required List<Map<String, dynamic>> files, required String title}) async {
  await setScreenSecure(true);
  if (!context.mounted) return;
  await Navigator.of(context).push(MaterialPageRoute(
    builder: (_) => Scaffold(
      backgroundColor: kLine,
      appBar: AppBar(title: Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700))),
      body: ProtectedFilesView(testId: testId, group: group, files: files),
    ),
  ));
  await restoreScreenSecure();
}

enum _View { split, paper, sheet }

/// Original-paper exam: the uploaded paper exactly as printed, plus an answer sheet (question number -> A/B/C/D).
class DocumentTestScreen extends StatefulWidget {
  const DocumentTestScreen({super.key, required this.test});
  final Map<String, dynamic> test;

  @override
  State<DocumentTestScreen> createState() => _DocumentTestScreenState();
}

class _DocumentTestScreenState extends State<DocumentTestScreen> {
  late final List<Map<String, dynamic>> _questions = (widget.test['questions'] as List).cast<Map<String, dynamic>>();
  late final Map<String, dynamic> _paper = (widget.test['paper'] as Map).cast<String, dynamic>();
  late final List<Map<String, dynamic>> _files = ((_paper['files'] as List?) ?? const []).map((e) => (e as Map).cast<String, dynamic>()).toList();
  late final int _totalSeconds = ((widget.test['remainingSeconds'] as num?) ?? (widget.test['durationMinutes'] as num) * 60).toInt();
  late final bool _calculator = widget.test['allowCalculator'] == true;
  Timer? _saver;
  String _savedSig = '';
  bool _saveFailed = false;
  late final DateTime _endsAt = DateTime.now().add(Duration(seconds: _totalSeconds));
  final Map<String, int> _answers = {};
  Timer? _timer;
  int _left = 0;
  bool _submitting = false;
  _View _view = _View.split;

  @override
  void initState() {
    super.initState();
    // resume answers auto-saved earlier for this attempt
    for (final a in ((widget.test['saved'] as List?) ?? const []).cast<Map<String, dynamic>>()) {
      final v = a['value'];
      if (v is num) _answers['${a['question']}'] = v.toInt();
    }
    _savedSig = jsonEncode(_answers);
    _saver = Timer.periodic(const Duration(seconds: 5), (_) => _autoSave());
    _left = _totalSeconds;
    setScreenSecure(true);
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      final left = _endsAt.difference(DateTime.now()).inSeconds;
      if (!mounted) return;
      setState(() => _left = left < 0 ? 0 : left);
      if (left <= 0 && !_submitting) _submit(auto: true);
    });
  }

  @override
  void dispose() {
    _saver?.cancel();
    _timer?.cancel();
    restoreScreenSecure();
    super.dispose();
  }

  String get _clock {
    final h = _left ~/ 3600, m = (_left % 3600) ~/ 60, s = _left % 60;
    String two(int x) => x.toString().padLeft(2, '0');
    return h > 0 ? '$h:${two(m)}:${two(s)}' : '${two(m)}:${two(s)}';
  }

  Future<void> _autoSave() async {
    if (_submitting) return;
    final sig = jsonEncode(_answers);
    if (sig == _savedSig) return;
    try {
      await Api.instance.post('/student/tests/${widget.test['_id']}/save', {'answers': [for (final e in _answers.entries) {'question': e.key, 'value': e.value}]});
      _savedSig = sig;
      if (_saveFailed && mounted) setState(() => _saveFailed = false);
    } on ApiException {
      if (!_saveFailed && mounted) setState(() => _saveFailed = true);
    }
  }

  Future<void> _submit({bool auto = false}) async {
    final unanswered = _questions.length - _answers.length;
    if (!auto) {
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text(tr('submitTestQ')),
          content: Text([if (unanswered > 0) tr('unansweredN', {'n': '$unanswered'}), tr('cannotChange')].join('\n')),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('keepGoing'))),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('submit'))),
          ],
        ),
      );
      if (ok != true) return;
    }
    setState(() => _submitting = true);
    _timer?.cancel();
    try {
      final res = await Api.instance.post('/student/tests/${widget.test['_id']}/submit', {
        'answers': [for (final e in _answers.entries) {'question': e.key, 'value': e.value}],
        'timeTakenSeconds': _totalSeconds - _left,
      });
      _saver?.cancel();
      if (!mounted) return;
      final id = (res['data'] as Map<String, dynamic>)['_id'] as String;
      Navigator.of(context).pushReplacement(MaterialPageRoute(builder: (_) => SecureScreen(child: ResultScreen(attemptId: id, justFinished: true))));
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _submitting = false);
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
        Future.delayed(const Duration(seconds: 8), () => mounted ? _submit(auto: true) : null);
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

  Widget _sheet() {
    return ListView.builder(
      padding: const EdgeInsets.fromLTRB(10, 6, 10, 16),
      itemCount: _questions.length,
      itemBuilder: (_, i) {
        final q = _questions[i];
        final id = '${q['_id']}';
        final opts = (q['options'] as List).length;
        final sel = _answers[id];
        return Container(
          margin: const EdgeInsets.only(bottom: 4),
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
          decoration: BoxDecoration(color: sel == null ? kSurface : kTintGreen, borderRadius: BorderRadius.circular(10)),
          child: Row(children: [
            SizedBox(width: 44, child: Text('${i + 1}.', style: TextStyle(fontWeight: FontWeight.w800, color: kInk))),
            for (var k = 0; k < opts; k++)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: InkWell(
                  borderRadius: BorderRadius.circular(20),
                  // tap to choose, tap the same letter again to clear
                  onTap: _submitting ? null : () => setState(() => sel == k ? _answers.remove(id) : _answers[id] = k),
                  child: Container(
                    width: 38,
                    height: 38,
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      shape: BoxShape.circle,
                      color: sel == k ? const Color(0xFF059669) : kSurface,
                      border: Border.all(color: sel == k ? const Color(0xFF059669) : kLine, width: 1.5),
                    ),
                    child: Text(_letters[k], style: TextStyle(fontWeight: FontWeight.w800, color: sel == k ? Colors.white : kMuted)),
                  ),
                ),
              ),
          ]),
        );
      },
    );
  }

  @override
  Widget build(BuildContext context) {
    final answered = _answers.length;
    final total = _questions.length;
    final low = _left <= 60;
    final paper = ProtectedFilesView(testId: '${widget.test['_id']}', group: 'paper', files: _files);
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop || _submitting) return;
        if (await _confirmLeave() && context.mounted) Navigator.of(context).pop();
      },
      child: Scaffold(
        backgroundColor: kTintSlate,
        appBar: AppBar(
          title: Text(loc(widget.test['title']), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          actions: [
            if (_saveFailed) Tooltip(message: tr('notSavedYet'), child: const Padding(padding: EdgeInsets.only(right: 4), child: Icon(Icons.cloud_off_rounded, size: 20))),
            if (_calculator) IconButton(tooltip: tr('calculator'), onPressed: () => showTestCalculator(context), icon: const Icon(Icons.calculate_outlined)),
            Container(
              margin: const EdgeInsets.only(right: 12),
              padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
              decoration: BoxDecoration(color: low ? Colors.red : Colors.black12, borderRadius: BorderRadius.circular(14)),
              child: Row(children: [
                Icon(Icons.timer_outlined, size: 16, color: low ? Colors.white : kInk),
                const SizedBox(width: 4),
                Text(_clock, style: TextStyle(fontWeight: FontWeight.w800, color: low ? Colors.white : kInk, fontFeatures: const [FontFeature.tabularFigures()])),
              ]),
            ),
          ],
        ),
        body: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(10, 8, 10, 4),
            child: SegmentedButton<_View>(
              segments: [
                ButtonSegment(value: _View.paper, icon: const Icon(Icons.description_outlined, size: 18), label: Text(tr('questionPaper'))),
                ButtonSegment(value: _View.split, icon: const Icon(Icons.vertical_split_outlined, size: 18), label: Text(tr('both'))),
                ButtonSegment(value: _View.sheet, icon: const Icon(Icons.checklist_rounded, size: 18), label: Text(tr('answerSheet'))),
              ],
              selected: {_view},
              showSelectedIcon: false,
              onSelectionChanged: (v) => setState(() => _view = v.first),
            ),
          ),
          // the paper widget stays alive (Offstage) so switching views does not download it again
          Expanded(
            flex: _view == _View.sheet ? 0 : 3,
            child: Offstage(offstage: _view == _View.sheet, child: Container(margin: const EdgeInsets.symmetric(horizontal: 8), color: kLine, child: paper)),
          ),
          if (_view != _View.paper) const Divider(height: 8, thickness: 2),
          if (_view != _View.paper) Expanded(flex: 2, child: _sheet()),
        ]),
        bottomNavigationBar: SafeArea(
          child: Container(
            padding: const EdgeInsets.fromLTRB(14, 8, 14, 8),
            decoration: BoxDecoration(color: kSurface, boxShadow: [BoxShadow(color: Color(0x14000000), blurRadius: 8, offset: Offset(0, -2))]),
            child: Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                  Text(tr('answeredOf', {'a': '$answered', 'b': '$total'}), style: const TextStyle(fontWeight: FontWeight.w800, color: Color(0xFF059669))),
                  Text(tr('unansweredN', {'n': '${total - answered}'}), style: TextStyle(fontSize: 12, color: kMuted)),
                ]),
              ),
              FilledButton.icon(
                onPressed: _submitting ? null : () => _submit(),
                icon: _submitting ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.send_rounded, size: 18),
                label: Text(tr('submit')),
              ),
            ]),
          ),
        ),
      ),
    );
  }
}
