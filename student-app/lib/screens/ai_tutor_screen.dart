import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';

/// Localised, friendly text for a failed AI call (never the provider's own message).
String aiErrorText(Object e) {
  if (e is ApiException) {
    switch (e.code) {
      case 'quota':
        return tr('aiErr_quota');
      case 'rate_limit':
      case 'busy':
        return tr('aiErr_busy');
      case 'blocked':
        return tr('aiErr_blocked');
      case 'limit_daily':
        return tr('aiErr_limit_daily');
      case 'limit_month':
        return tr('aiErr_limit_month');
      case 'global_limit':
        return tr('aiErr_global_limit');
      case 'disabled':
        return tr('aiNotEnabled');
      case 'unavailable':
      case 'config':
      case 'bad_response':
        return tr('aiErr_unavailable');
    }
    return e.message;
  }
  return tr('aiErr_unavailable');
}

const _kAiAmber = Color(0xFFB45309);
const _kOfficial = Color(0xFF047857);

class _Msg {
  _Msg.user(this.text)
      : isUser = true,
        sources = const [],
        error = false;
  _Msg.ai(this.text, this.sources, {this.error = false}) : isUser = false;
  final bool isUser;
  final String text;
  final List<Map<String, dynamic>> sources;
  final bool error;
}

/// Chat with the AI tutor. AI text and the institute's own material (sources) are shown in clearly different boxes.
class AiTutorScreen extends StatefulWidget {
  const AiTutorScreen({super.key, this.topicId, this.topicName});
  final String? topicId;
  final String? topicName;

  @override
  State<AiTutorScreen> createState() => _AiTutorScreenState();
}

class _AiTutorScreenState extends State<AiTutorScreen> {
  final _ctrl = TextEditingController();
  final _scroll = ScrollController();
  final List<_Msg> _msgs = [];
  String? _topicId;
  String? _topicName;
  String? _chatId;
  String? _lastQuestion;
  int? _left;
  bool _sending = false;
  late final Future<Map<String, dynamic>> _status = _loadStatus();

  @override
  void initState() {
    super.initState();
    _topicId = widget.topicId;
    _topicName = widget.topicName;
  }

  @override
  void dispose() {
    _ctrl.dispose();
    _scroll.dispose();
    super.dispose();
  }

  Future<Map<String, dynamic>> _loadStatus() async {
    final d = (await Api.instance.get('/student/ai/status'))['data'] as Map<String, dynamic>;
    _left = (d['remainingToday'] as num?)?.toInt();
    return d;
  }

  void _toEnd() => WidgetsBinding.instance.addPostFrameCallback((_) {
        if (_scroll.hasClients) _scroll.animateTo(_scroll.position.maxScrollExtent, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
      });

  Future<void> _send([String? text]) async {
    final q = (text ?? _ctrl.text).trim();
    if (q.isEmpty || _sending) return;
    setState(() {
      _sending = true;
      _lastQuestion = q;
      if (_msgs.isNotEmpty && _msgs.last.error) _msgs.removeLast();
      _msgs.add(_Msg.user(q));
      _ctrl.clear();
    });
    _toEnd();
    try {
      final d = (await Api.instance.post('/student/ai/ask', {'message': q, 'topicId': _topicId, 'chatId': _chatId}))['data'] as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _chatId = d['chatId'] as String?;
        _left = ((d['usage'] as Map?)?['remainingToday'] as num?)?.toInt() ?? _left;
        _msgs.add(_Msg.ai(d['answer'] as String, ((d['sources'] as List?) ?? const []).cast<Map<String, dynamic>>()));
      });
    } catch (e) {
      if (!mounted) return;
      setState(() => _msgs.add(_Msg.ai(aiErrorText(e), const [], error: true)));
    } finally {
      if (mounted) setState(() => _sending = false);
      _toEnd();
    }
  }

  Future<void> _pickTopic() async {
    final subjects = ((await Api.instance.get('/student/syllabus'))['data'] as List).cast<Map<String, dynamic>>();
    final items = <Map<String, String>>[];
    void walk(Map<String, dynamic> t, String path) {
      items.add({'id': '${t['_id']}', 'name': loc(t['name']), 'path': path});
      for (final k in (t['children'] as List).cast<Map<String, dynamic>>()) {
        walk(k, '$path › ${loc(t['name'])}');
      }
    }

    for (final s in subjects) {
      for (final c in (s['chapters'] as List).cast<Map<String, dynamic>>()) {
        for (final t in (c['topics'] as List).cast<Map<String, dynamic>>()) {
          walk(t, '${loc(s['name'])} › ${loc(c['name'])}');
        }
      }
    }
    if (!mounted) return;
    final picked = await showModalBottomSheet<Map<String, String>?>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => SizedBox(
        height: MediaQuery.of(ctx).size.height * 0.7,
        child: ListView(children: [
          Padding(padding: const EdgeInsets.fromLTRB(16, 0, 16, 8), child: Text(tr('aiPickTopic'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
          ListTile(leading: const Icon(Icons.clear), title: Text(tr('aiNoTopic')), onTap: () => Navigator.pop(ctx, <String, String>{})),
          for (final i in items) ListTile(dense: true, title: Text(i['name']!), subtitle: Text(i['path']!, style: const TextStyle(fontSize: 11.5)), onTap: () => Navigator.pop(ctx, i)),
        ]),
      ),
    );
    if (picked == null) return;
    setState(() {
      _topicId = picked['id'];
      _topicName = picked['name'];
      _chatId = null;
    });
  }

  Future<void> _practice() async {
    final count = await showDialog<int>(
      context: context,
      builder: (ctx) => SimpleDialog(title: Text(tr('aiMakePractice')), children: [
        for (final n in const [3, 5]) SimpleDialogOption(onPressed: () => Navigator.pop(ctx, n), child: Text(tr('questionsCount', {'n': '$n'}))),
      ]),
    );
    if (count == null || !mounted) return;
    showDialog<void>(context: context, barrierDismissible: false, builder: (_) => const Center(child: CircularProgressIndicator(color: kBrand)));
    try {
      final d = (await Api.instance.post('/student/ai/practice', {'topicId': _topicId, 'count': count}))['data'] as Map<String, dynamic>;
      if (!mounted) return;
      Navigator.of(context).pop();
      setState(() => _left = ((d['usage'] as Map?)?['remainingToday'] as num?)?.toInt() ?? _left);
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => AiPracticeScreen(questions: (d['questions'] as List).cast<Map<String, dynamic>>(), topicName: _topicName ?? '')));
    } catch (e) {
      if (!mounted) return;
      Navigator.of(context).pop();
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(aiErrorText(e))));
    }
  }

  Widget _banner(String text, {Color? color, Color fg = _kAiAmber, IconData icon = Icons.smart_toy_outlined}) => Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        color: color ?? kPeachSoft,
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icon, size: 16, color: fg),
          const SizedBox(width: 8),
          Expanded(child: Text(text, style: TextStyle(fontSize: 12, color: fg, height: 1.3))),
        ]),
      );

  Widget _bubble(_Msg m) {
    if (m.isUser) {
      return Align(
        alignment: Alignment.centerRight,
        child: Container(
          constraints: BoxConstraints(maxWidth: MediaQuery.of(context).size.width * 0.8),
          margin: const EdgeInsets.only(bottom: 10, left: 40),
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(color: kBrand, borderRadius: BorderRadius.circular(14)),
          child: Text(m.text, style: const TextStyle(color: Colors.white, height: 1.35)),
        ),
      );
    }
    if (m.error) {
      return Container(
        margin: const EdgeInsets.only(bottom: 10, right: 20),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: kTintRed, borderRadius: BorderRadius.circular(14), border: Border.all(color: const Color(0xFFFECACA))),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(m.text, style: const TextStyle(color: Color(0xFF991B1B), height: 1.35)),
          if (_lastQuestion != null) TextButton.icon(onPressed: _sending ? null : () => _send(_lastQuestion), icon: const Icon(Icons.refresh, size: 18), label: Text(tr('aiRetry'))),
        ]),
      );
    }
    return Container(
      margin: const EdgeInsets.only(bottom: 12, right: 20),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Container(
          width: double.infinity,
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: kTintAmber, borderRadius: BorderRadius.circular(14), border: Border.all(color: kTintAmber)),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              const Icon(Icons.auto_awesome, size: 14, color: _kAiAmber),
              const SizedBox(width: 5),
              Text(tr('aiAnswerLabel'), style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: _kAiAmber)),
            ]),
            const SizedBox(height: 6),
            SelectableText(m.text, style: TextStyle(height: 1.45, color: kInk)),
          ]),
        ),
        if (m.sources.isNotEmpty)
          Container(
            width: double.infinity,
            margin: const EdgeInsets.only(top: 6),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: kTintGreen, borderRadius: BorderRadius.circular(12), border: Border.all(color: const Color(0xFFA7F3D0))),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                const Icon(Icons.verified_outlined, size: 14, color: _kOfficial),
                const SizedBox(width: 5),
                Text(tr('aiOfficialLabel'), style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: _kOfficial)),
              ]),
              const SizedBox(height: 4),
              for (final s in m.sources)
                Padding(
                  padding: const EdgeInsets.only(top: 2),
                  child: Text(s['type'] == 'topic' ? '${loc(s['name'])}  ·  ${s['path'] ?? ''}' : '${loc(s['title'])}  (${tr('type_${s['materialType']}')})', style: const TextStyle(fontSize: 12.5, color: Color(0xFF065F46))),
                ),
            ]),
          ),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text(tr('aiTutor'), style: const TextStyle(fontWeight: FontWeight.w700)),
        actions: [if (_topicId != null) IconButton(tooltip: tr('aiMakePractice'), icon: const Icon(Icons.quiz_outlined), onPressed: _practice)],
      ),
      body: FutureBuilder<Map<String, dynamic>>(
        future: _status,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator(color: kBrand));
          if (snap.hasError) return Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(aiErrorText(snap.error!), textAlign: TextAlign.center)));
          final st = snap.data!;
          if (st['allowed'] != true) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(28),
                child: Column(mainAxisSize: MainAxisSize.min, children: [
                  Icon(Icons.smart_toy_outlined, size: 56, color: kMuted),
                  const SizedBox(height: 12),
                  Text(tr('aiNotEnabled'), textAlign: TextAlign.center, style: TextStyle(color: kMuted, height: 1.4)),
                ]),
              ),
            );
          }
          return Column(children: [
            _banner(tr('aiBanner')),
            Padding(
              padding: const EdgeInsets.fromLTRB(12, 8, 12, 0),
              child: Row(children: [
                Expanded(
                  child: Align(
                    alignment: Alignment.centerLeft,
                    child: ActionChip(
                      avatar: const Icon(Icons.menu_book_outlined, size: 16),
                      label: Text(_topicName ?? tr('aiPickTopic'), overflow: TextOverflow.ellipsis),
                      onPressed: _pickTopic,
                    ),
                  ),
                ),
                if (_left != null) Text(tr('aiLeftToday', {'n': '$_left'}), style: TextStyle(fontSize: 12, color: kMuted)),
              ]),
            ),
            Expanded(
              child: _msgs.isEmpty
                  ? ListView(padding: const EdgeInsets.all(16), children: [
                      const SizedBox(height: 30),
                      const Icon(Icons.auto_awesome, size: 44, color: kOrange),
                      const SizedBox(height: 10),
                      Text(tr('aiHint'), textAlign: TextAlign.center, style: TextStyle(color: kMuted)),
                      const SizedBox(height: 16),
                      Wrap(alignment: WrapAlignment.center, spacing: 8, runSpacing: 8, children: [
                        for (final k in const ['aiQ1', 'aiQ2', 'aiQ3']) ActionChip(label: Text(tr(k)), onPressed: () => _send(tr(k))),
                      ]),
                    ])
                  : ListView(controller: _scroll, padding: const EdgeInsets.all(14), children: [
                      for (final m in _msgs) _bubble(m),
                      if (_sending) Padding(padding: const EdgeInsets.all(8), child: Row(children: [const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: kBrand)), const SizedBox(width: 10), Text(tr('aiThinking'), style: TextStyle(color: kMuted))])),
                    ]),
            ),
            SafeArea(
              top: false,
              child: Padding(
                padding: const EdgeInsets.fromLTRB(12, 6, 12, 10),
                child: Row(children: [
                  Expanded(
                    child: TextField(
                      controller: _ctrl,
                      minLines: 1,
                      maxLines: 4,
                      maxLength: 1000,
                      textInputAction: TextInputAction.send,
                      onSubmitted: (_) => _send(),
                      decoration: InputDecoration(hintText: tr('aiHint'), counterText: '', border: OutlineInputBorder(borderRadius: BorderRadius.circular(24)), contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  IconButton.filled(style: IconButton.styleFrom(backgroundColor: kOrange), onPressed: _sending ? null : _send, icon: const Icon(Icons.send)),
                ]),
              ),
            ),
          ]);
        },
      ),
    );
  }
}

/// AI-made MCQs for one topic. Local only: nothing is saved and nothing counts toward test results.
class AiPracticeScreen extends StatefulWidget {
  const AiPracticeScreen({super.key, required this.questions, required this.topicName});
  final List<Map<String, dynamic>> questions;
  final String topicName;

  @override
  State<AiPracticeScreen> createState() => _AiPracticeScreenState();
}

class _AiPracticeScreenState extends State<AiPracticeScreen> {
  final Map<int, int> _picked = {};

  @override
  Widget build(BuildContext context) {
    final correct = _picked.entries.where((e) => e.value == widget.questions[e.key]['correctIndex']).length;
    return Scaffold(
      appBar: AppBar(title: Text(tr('aiPractice'), style: const TextStyle(fontWeight: FontWeight.w700))),
      body: PageList(children: [
        Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(color: kTintAmber, borderRadius: BorderRadius.circular(10), border: Border.all(color: kTintAmber)),
          child: Text(tr('aiPracticeBanner'), style: const TextStyle(fontSize: 12.5, color: _kAiAmber, height: 1.35)),
        ),
        const SizedBox(height: 8),
        if (widget.topicName.isNotEmpty) Text(widget.topicName, style: const TextStyle(fontWeight: FontWeight.w800, color: kBrand)),
        if (_picked.length == widget.questions.length) Padding(padding: const EdgeInsets.only(top: 6), child: Text(tr('aiScoreN', {'a': '$correct', 'b': '${widget.questions.length}'}), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w900, color: Color(0xFF059669)))),
        const SizedBox(height: 8),
        for (var i = 0; i < widget.questions.length; i++) ...[
          _card(i),
          const SizedBox(height: 10),
        ],
      ]),
    );
  }

  Widget _card(int i) {
    final q = widget.questions[i];
    final options = (q['options'] as List).cast<String>();
    final done = _picked.containsKey(i);
    final right = q['correctIndex'] as int;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text('Q${i + 1}. ${q['question']}', style: const TextStyle(fontWeight: FontWeight.w700, height: 1.4)),
          const SizedBox(height: 10),
          for (var k = 0; k < options.length; k++)
            InkWell(
              borderRadius: BorderRadius.circular(10),
              onTap: done ? null : () => setState(() => _picked[i] = k),
              child: Container(
                width: double.infinity,
                margin: const EdgeInsets.only(bottom: 6),
                padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: !done ? kSurface : (k == right ? kTintGreen : (_picked[i] == k ? kTintRed : kSurface)),
                  border: Border.all(color: kLine),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Text('${String.fromCharCode(65 + k)}.  ${options[k]}'),
              ),
            ),
          if (done && ((q['explanation'] as String?) ?? '').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 4), child: Text('${tr('explanation')}: ${q['explanation']}', style: TextStyle(color: kMuted, fontSize: 13))),
        ]),
      ),
    );
  }
}
