import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import '../widgets/ui_kit.dart';

/// Daily Quiz + practice. Questions come only from the practice pool on the server (never from a draft, upcoming or
/// running test), answers are marked on the server.
class QuizScreen extends StatefulWidget {
  const QuizScreen({super.key});

  @override
  State<QuizScreen> createState() => _QuizScreenState();
}

class _QuizScreenState extends State<QuizScreen> {
  int _reload = 0;
  String? _subject;
  String? _topic;
  String? _difficulty;
  int _count = 10;

  Future<Map<String, dynamic>> _load() async {
    final r = await Future.wait([
      Api.instance.get('/student/quiz/daily'),
      Api.instance.get('/student/quiz/options'),
      Api.instance.get('/student/quiz/history'),
    ]);
    return {'daily': r[0]['data'], 'options': r[1]['data'], 'history': r[2]['data']};
  }

  Future<void> _play(String mode, List<Map<String, dynamic>> questions) async {
    if (questions.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('noPracticeQuestions'))));
      return;
    }
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => QuizPlayScreen(mode: mode, questions: questions, subject: _subject, topic: _topic, difficulty: _difficulty)));
    if (mounted) setState(() => _reload++);
  }

  Future<void> _startPractice() async {
    try {
      final r = await Api.instance.get('/student/quiz/practice', query: {
        'count': _count,
        if (_subject != null) 'subject': _subject,
        if (_topic != null) 'topic': _topic,
        if (_difficulty != null) 'difficulty': _difficulty,
      });
      if (!mounted) return;
      await _play(_topic != null ? 'topic' : _subject != null ? 'subject' : 'mixed', ((r['data'] as Map)['questions'] as List).cast<Map<String, dynamic>>());
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('dailyQuiz')),
        body: AsyncView<Map<String, dynamic>>(
          key: ValueKey(_reload),
          load: _load,
          builder: (context, d) {
            final daily = d['daily'] as Map<String, dynamic>;
            final opts = d['options'] as Map<String, dynamic>;
            final hist = d['history'] as Map<String, dynamic>;
            final stats = hist['stats'] as Map<String, dynamic>;
            final subjects = (opts['subjects'] as List).cast<Map<String, dynamic>>();
            final topics = _subject == null ? const <Map<String, dynamic>>[] : ((subjects.firstWhere((s) => s['_id'] == _subject, orElse: () => {'topics': []})['topics'] as List).cast<Map<String, dynamic>>());
            final rounds = (hist['rounds'] as List).cast<Map<String, dynamic>>();
            final total = (opts['total'] as num?)?.toInt() ?? 0;
            return PageList(children: [
              // today's quiz
              Container(
                padding: const EdgeInsets.all(18),
                decoration: BoxDecoration(gradient: const LinearGradient(colors: [Color(0xFFC2500D), kBrand]), borderRadius: BorderRadius.circular(20)),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    const Icon(Icons.local_fire_department_rounded, color: Color(0xFFFFD36B)),
                    const SizedBox(width: 6),
                    Text(tr('dayStreakN', {'n': '${stats['dailyStreak'] ?? 0}'}), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700)),
                    const Spacer(),
                    Text(fmtDate(DateTime.now()), style: const TextStyle(color: Colors.white70, fontSize: 12)),
                  ]),
                  const SizedBox(height: 12),
                  Text(tr('todaysQuiz'), style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w800)),
                  const SizedBox(height: 4),
                  Text(
                    daily['done'] == true
                        ? tr('dailyDoneScore', {'c': '${(daily['attempt'] as Map)['correct']}', 't': '${(daily['attempt'] as Map)['total']}'})
                        : tr('dailyQuizSub', {'n': '${(daily['questions'] as List?)?.length ?? 0}'}),
                    style: const TextStyle(color: Colors.white70),
                  ),
                  const SizedBox(height: 14),
                  if (daily['done'] != true)
                    FilledButton.icon(
                      style: FilledButton.styleFrom(backgroundColor: Colors.white, foregroundColor: kBrand),
                      onPressed: () => _play('daily', ((daily['questions'] as List?) ?? const []).cast<Map<String, dynamic>>()),
                      icon: const Icon(Icons.play_arrow_rounded),
                      label: Text(tr('startQuiz')),
                    )
                  else
                    Row(children: [const Icon(Icons.check_circle_rounded, color: Colors.white), const SizedBox(width: 6), Text(tr('comeBackTomorrow'), style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700))]),
                ]),
              ),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(child: _Stat(label: tr('answered'), value: '${stats['answered'] ?? 0}', icon: Icons.task_alt_rounded, color: kAccentBlue)),
                const SizedBox(width: 10),
                Expanded(child: _Stat(label: tr('accuracy'), value: '${stats['accuracy'] ?? 0}%', icon: Icons.track_changes_rounded, color: kSuccess)),
                const SizedBox(width: 10),
                Expanded(child: _Stat(label: tr('practiceStreak'), value: '${stats['practiceStreak'] ?? 0}', icon: Icons.bolt_rounded, color: kOrange)),
              ]),

              // practice builder
              AppSectionHeader(title: tr('practice'), icon: Icons.fitness_center_rounded),
              Container(
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(kRadius), border: Border.all(color: kBorder)),
                child: total == 0
                    ? EmptyState(icon: Icons.quiz_outlined, title: tr('noPracticeQuestions'), message: tr('noPracticeHint'))
                    : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                        DropdownButtonFormField<String?>(
                          initialValue: _subject,
                          isExpanded: true,
                          decoration: InputDecoration(labelText: tr('subject'), isDense: true),
                          items: [
                            DropdownMenuItem<String?>(value: null, child: Text(tr('allSubjectsN', {'n': '$total'}))),
                            for (final s in subjects) DropdownMenuItem<String?>(value: s['_id'] as String, child: Text('${loc(s['name'])} (${s['count']})', overflow: TextOverflow.ellipsis)),
                          ],
                          onChanged: (v) => setState(() {
                            _subject = v;
                            _topic = null;
                          }),
                        ),
                        if (topics.isNotEmpty) ...[
                          const SizedBox(height: 10),
                          DropdownButtonFormField<String?>(
                            initialValue: _topic,
                            isExpanded: true,
                            decoration: InputDecoration(labelText: tr('topic'), isDense: true),
                            items: [
                              DropdownMenuItem<String?>(value: null, child: Text(tr('allTopics'))),
                              for (final t in topics) DropdownMenuItem<String?>(value: t['_id'] as String, child: Text('${loc(t['name'])} (${t['count']})', overflow: TextOverflow.ellipsis)),
                            ],
                            onChanged: (v) => setState(() => _topic = v),
                          ),
                        ],
                        const SizedBox(height: 10),
                        Wrap(spacing: 8, runSpacing: 6, children: [
                          ChoiceChip(label: Text(tr('anyLevel')), selected: _difficulty == null, onSelected: (_) => setState(() => _difficulty = null)),
                          for (final x in ['easy', 'medium', 'hard']) ChoiceChip(label: Text(tr('diff_$x')), selected: _difficulty == x, onSelected: (_) => setState(() => _difficulty = x)),
                        ]),
                        const SizedBox(height: 10),
                        Row(children: [
                          Text(tr('questionsN'), style: TextStyle(color: kMuted)),
                          const Spacer(),
                          SegmentedButton<int>(
                            showSelectedIcon: false,
                            segments: const [ButtonSegment(value: 5, label: Text('5')), ButtonSegment(value: 10, label: Text('10')), ButtonSegment(value: 20, label: Text('20'))],
                            selected: {_count},
                            onSelectionChanged: (s) => setState(() => _count = s.first),
                          ),
                        ]),
                        const SizedBox(height: 12),
                        FilledButton.icon(onPressed: _startPractice, icon: const Icon(Icons.play_arrow_rounded), label: Text(tr('startPractice'))),
                      ]),
              ),

              if ((stats['bySubject'] as List).isNotEmpty) ...[
                AppSectionHeader(title: tr('subjectAccuracy'), icon: Icons.insights_rounded),
                for (final s in (stats['bySubject'] as List).cast<Map<String, dynamic>>())
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [Expanded(child: Text(loc((s['subject'] as Map)['name']), style: TextStyle(fontWeight: FontWeight.w600, color: kInk))), Text('${s['accuracy']}% · ${s['correct']}/${s['total']}', style: TextStyle(color: kMuted, fontSize: 12.5))]),
                      const SizedBox(height: 4),
                      ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: ((s['accuracy'] as num) / 100).toDouble(), minHeight: 7, color: (s['accuracy'] as num) >= 60 ? kSuccess : kWarning)),
                    ]),
                  ),
              ],

              AppSectionHeader(title: tr('practiceHistory'), icon: Icons.history_rounded),
              if (rounds.isEmpty) EmptyNote(tr('noPracticeYet')),
              for (final r in rounds.take(20))
                Card(
                  margin: const EdgeInsets.only(bottom: 8),
                  child: ListTile(
                    leading: IconBadge(r['mode'] == 'daily' ? Icons.today_rounded : Icons.fitness_center_rounded, color: r['mode'] == 'daily' ? kOrange : kAccentBlue),
                    title: Text(r['mode'] == 'daily' ? tr('todaysQuiz') : (r['topic'] != null ? loc((r['topic'] as Map)['name']) : r['subject'] != null ? loc((r['subject'] as Map)['name']) : tr('mixedPractice'))),
                    subtitle: Text(fmtDateTime(r['createdAt'])),
                    trailing: Text('${r['correct']}/${r['total']}', style: TextStyle(fontWeight: FontWeight.w800, fontSize: 16, color: kInk)),
                  ),
                ),
            ]);
          },
        ),
      );
}

class _Stat extends StatelessWidget {
  const _Stat({required this.label, required this.value, required this.icon, required this.color});
  final String label;
  final String value;
  final IconData icon;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(kRadiusSmall), border: Border.all(color: kBorder)),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Icon(icon, color: color, size: 20),
          const SizedBox(height: 6),
          Text(value, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: kInk)),
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: kMuted)),
        ]),
      );
}

/// One round: pick an answer, check it (instant feedback + explanation), next; summary at the end.
class QuizPlayScreen extends StatefulWidget {
  const QuizPlayScreen({super.key, required this.mode, required this.questions, this.subject, this.topic, this.difficulty});
  final String mode;
  final List<Map<String, dynamic>> questions;
  final String? subject;
  final String? topic;
  final String? difficulty;

  @override
  State<QuizPlayScreen> createState() => _QuizPlayScreenState();
}

class _QuizPlayScreenState extends State<QuizPlayScreen> {
  final DateTime _started = DateTime.now();
  final Map<String, int> _selected = {};
  final Map<String, Map<String, dynamic>> _checked = {};
  int _i = 0;
  bool _busy = false;
  Map<String, dynamic>? _summary;

  Map<String, dynamic> get _q => widget.questions[_i];

  Future<void> _check() async {
    final id = _q['_id'] as String;
    if (!_selected.containsKey(id)) return;
    setState(() => _busy = true);
    try {
      final r = await Api.instance.post('/student/quiz/check', {'question': id, 'selected': _selected[id]});
      setState(() => _checked[id] = r['data'] as Map<String, dynamic>);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _finish() async {
    setState(() => _busy = true);
    try {
      final r = await Api.instance.post('/student/quiz/finish', {
        'mode': widget.mode,
        'subject': widget.subject,
        'topic': widget.topic,
        'difficulty': widget.difficulty,
        'timeTakenSeconds': DateTime.now().difference(_started).inSeconds,
        'items': [for (final q in widget.questions) {'question': q['_id'], 'selected': _selected[q['_id']]}],
      });
      if (mounted) setState(() => _summary = r['data'] as Map<String, dynamic>);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_summary != null) return _summaryView();
    final q = _q;
    final id = q['_id'] as String;
    final options = (q['options'] as List).cast<Map<String, dynamic>>();
    final checked = _checked[id];
    final last = _i == widget.questions.length - 1;
    final passage = loc(q['passage']);
    final image = (q['image'] as String?) ?? '';
    return PopScope(
      canPop: _selected.isEmpty,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final nav = Navigator.of(context);
        final leave = await showDialog<bool>(context: context, builder: (ctx) => AlertDialog(title: Text(tr('leaveQuizQ')), actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('stay'))), TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('leave')))]));
        if (leave == true) nav.pop();
      },
      child: Scaffold(
        appBar: BrandAppBar(title: widget.mode == 'daily' ? tr('todaysQuiz') : tr('practice')),
        body: Column(children: [
          LinearProgressIndicator(value: (_i + 1) / widget.questions.length, minHeight: 4),
          Expanded(
            child: ListView(padding: const EdgeInsets.all(kGap), children: [
              Row(children: [
                Text(tr('questionOf', {'a': '${_i + 1}', 'b': '${widget.questions.length}'}), style: TextStyle(color: kMuted, fontWeight: FontWeight.w600)),
                const Spacer(),
                if (q['difficulty'] != null) StatusPill(tr('diff_${q['difficulty']}'), color: q['difficulty'] == 'hard' ? kError : q['difficulty'] == 'easy' ? kSuccess : kWarning),
              ]),
              if (q['subject'] != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text([loc((q['subject'] as Map)['name']), if (q['topic'] != null) loc((q['topic'] as Map)['name'])].join(' › '), style: TextStyle(fontSize: 12, color: kMuted))),
              const SizedBox(height: 12),
              if (passage.isNotEmpty) Container(margin: const EdgeInsets.only(bottom: 12), padding: const EdgeInsets.all(12), decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(10)), child: Text(passage, style: TextStyle(height: 1.45, color: kInk))),
              Text(loc(q['question']), style: TextStyle(fontSize: 17, height: 1.45, fontWeight: FontWeight.w600, color: kInk)),
              if (image.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 12), child: ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.network(resolveUrl(image), errorBuilder: (_, _, _) => const SizedBox.shrink()))),
              const SizedBox(height: 16),
              for (var k = 0; k < options.length; k++)
                Builder(builder: (_) {
                  final i = (options[k]['i'] as num).toInt();
                  final sel = _selected[id] == i;
                  Color border = sel ? kOrange : kLine;
                  Color bg = sel ? kPeachSoft : kSurface;
                  IconData? mark;
                  if (checked != null) {
                    if (i == checked['correctIndex']) {
                      border = kSuccess;
                      bg = kTintGreen;
                      mark = Icons.check_circle_rounded;
                    } else if (sel) {
                      border = kError;
                      bg = kTintRed;
                      mark = Icons.cancel_rounded;
                    }
                  }
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(12),
                      onTap: checked != null ? null : () => setState(() => _selected[id] = i),
                      child: Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(12), border: Border.all(color: border, width: sel || mark != null ? 2 : 1)),
                        child: Row(children: [
                          CircleAvatar(radius: 14, backgroundColor: sel ? kBrand : kTintSlate, child: Text(String.fromCharCode(65 + k), style: TextStyle(fontSize: 13, fontWeight: FontWeight.w800, color: sel ? Colors.white : kInk))),
                          const SizedBox(width: 12),
                          Expanded(child: Text(loc(options[k]), style: TextStyle(fontSize: 15.5, height: 1.35, color: kInk))),
                          if (mark != null) Icon(mark, color: border),
                        ]),
                      ),
                    ),
                  );
                }),
              if (checked != null) ...[
                const SizedBox(height: 6),
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(color: checked['correct'] == true ? kTintGreen : kTintRed, borderRadius: BorderRadius.circular(12)),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [Icon(checked['correct'] == true ? Icons.celebration_rounded : Icons.info_outline_rounded, color: checked['correct'] == true ? kSuccess : kError), const SizedBox(width: 8), Text(checked['correct'] == true ? tr('correctAnswer') : tr('wrongAnswer'), style: TextStyle(fontWeight: FontWeight.w800, color: kInk))]),
                    if (loc(checked['explanation']).isNotEmpty) ...[const SizedBox(height: 8), Text(loc(checked['explanation']), style: TextStyle(height: 1.4, color: kInk))],
                  ]),
                ),
              ],
            ]),
          ),
          SafeArea(
            top: false,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(kGap, 6, kGap, 12),
              child: Row(children: [
                if (checked == null)
                  TextButton(onPressed: _busy ? null : () => last ? _finish() : setState(() => _i++), child: Text(tr('skip'))),
                const SizedBox(width: 8),
                Expanded(
                  child: checked == null
                      ? FilledButton(onPressed: _busy || !_selected.containsKey(id) ? null : _check, child: Text(tr('checkAnswer')))
                      : FilledButton(onPressed: _busy ? null : () => last ? _finish() : setState(() => _i++), child: Text(last ? tr('finish') : tr('next'))),
                ),
              ]),
            ),
          ),
        ]),
      ),
    );
  }

  Widget _summaryView() {
    final s = _summary!;
    final total = (s['total'] as num).toInt();
    final correct = (s['correct'] as num).toInt();
    final pct = total == 0 ? 0 : (correct * 100 / total).round();
    return Scaffold(
      appBar: BrandAppBar(title: tr('quizResult')),
      body: ListView(padding: const EdgeInsets.all(kGap), children: [
        Container(
          padding: const EdgeInsets.all(20),
          decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(20), border: Border.all(color: kBorder)),
          child: Column(children: [
            Icon(pct >= 60 ? Icons.emoji_events_rounded : Icons.trending_up_rounded, size: 48, color: pct >= 60 ? kWarning : kOrange),
            const SizedBox(height: 8),
            Text('$correct / $total', style: TextStyle(fontSize: 32, fontWeight: FontWeight.w800, color: kInk)),
            Text(tr('scorePct', {'p': '$pct'}), style: TextStyle(color: kMuted)),
            const SizedBox(height: 12),
            Wrap(spacing: 8, children: [
              StatusPill('${tr('correctShort')} $correct', color: kSuccess),
              StatusPill('${tr('wrongShort')} ${s['wrong']}', color: kError),
              StatusPill('${tr('skippedShort')} ${s['skipped']}', color: kMuted),
            ]),
          ]),
        ),
        const SizedBox(height: 16),
        for (final r in (s['review'] as List).cast<Map<String, dynamic>>())
          Builder(builder: (_) {
            final q = widget.questions.firstWhere((x) => x['_id'] == r['question'], orElse: () => const {});
            if (q.isEmpty) return const SizedBox.shrink();
            final opts = (q['options'] as List).cast<Map<String, dynamic>>();
            String optText(dynamic idx) {
              final o = opts.cast<Map<String, dynamic>?>().firstWhere((o) => o!['i'] == idx, orElse: () => null);
              return o == null ? '—' : loc(o);
            }

            return Card(
              margin: const EdgeInsets.only(bottom: 10),
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Icon(r['selected'] == null ? Icons.remove_circle_outline : (r['correct'] == true ? Icons.check_circle_rounded : Icons.cancel_rounded), color: r['selected'] == null ? kMuted : (r['correct'] == true ? kSuccess : kError), size: 20),
                    const SizedBox(width: 8),
                    Expanded(child: Text(loc(q['question']), style: TextStyle(fontWeight: FontWeight.w600, color: kInk))),
                  ]),
                  const SizedBox(height: 6),
                  if (r['selected'] != null && r['correct'] != true) Text('${tr('yourAnswer')}: ${optText(r['selected'])}', style: const TextStyle(color: kError, fontSize: 13)),
                  Text('${tr('correctAnswer')}: ${optText(r['correctIndex'])}', style: const TextStyle(color: kSuccess, fontSize: 13, fontWeight: FontWeight.w700)),
                  if (loc(r['explanation']).isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(loc(r['explanation']), style: TextStyle(color: kMuted, fontSize: 13, height: 1.35))),
                ]),
              ),
            );
          }),
        const SizedBox(height: 8),
        FilledButton(onPressed: () => Navigator.pop(context), child: Text(tr('done'))),
      ]),
    );
  }
}
