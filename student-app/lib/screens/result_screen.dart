import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import 'document_test_screen.dart';
import 'hard_copy.dart';

String _timeText(num seconds) {
  final m = seconds ~/ 60;
  final s = seconds.toInt() % 60;
  return m > 0 ? '${m}m ${s}s' : '${s}s';
}

/// Score summary, accuracy / time, subject-wise strengths and weaknesses, and a question-by-question review
/// (correct answers are revealed only here, after submission).
class ResultScreen extends StatelessWidget {
  const ResultScreen({super.key, required this.attemptId, this.justFinished = false});
  final String attemptId;
  final bool justFinished;

  Future<Map<String, dynamic>> _load() async => (await Api.instance.get('/student/attempts/$attemptId'))['data'] as Map<String, dynamic>;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(tr('result'), style: const TextStyle(fontWeight: FontWeight.w700))),
      body: AsyncView<Map<String, dynamic>>(
        load: _load,
        builder: (context, d) {
          final test = d['test'] as Map<String, dynamic>;
          final paper = (d['paper'] as Map?)?.cast<String, dynamic>();
          final isDoc = d['format'] == 'document';
          if (d['resultPending'] == true) return _PendingResult(data: d, justFinished: justFinished, paper: paper);
          final total = (test['totalMarks'] as num);
          final score = (d['score'] as num);
          final review = (d['review'] as List).cast<Map<String, dynamic>>();
          final bySubject = ((d['bySubject'] as List?) ?? const []).cast<Map<String, dynamic>>();
          final percent = total > 0 ? (score / total * 100).clamp(0, 100).round() : 0;
          return PageList(
            children: [
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.all(22),
                decoration: BoxDecoration(
                  gradient: LinearGradient(colors: [kBrand, kInk]),
                  borderRadius: BorderRadius.circular(18),
                ),
                child: Column(children: [
                  if (justFinished) Text(tr('testSubmitted'), style: TextStyle(color: kPeachStrong, fontWeight: FontWeight.w600)),
                  Text(loc(test['title']), textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 10),
                  Text('${fmtNum(score)} / ${fmtNum(total)}', style: const TextStyle(color: Colors.white, fontSize: 38, fontWeight: FontWeight.w900)),
                  Text('$percent%', style: TextStyle(color: kPeachStrong, fontWeight: FontWeight.w700)),
                  const SizedBox(height: 14),
                  Row(mainAxisAlignment: MainAxisAlignment.spaceEvenly, children: [
                    _Pill(tr('correct'), '${d['correct']}', const Color(0xFF86EFAC)),
                    _Pill(tr('wrong'), '${d['wrong']}', const Color(0xFFFCA5A5)),
                    _Pill(tr('skipped'), '${d['unanswered']}', kLine),
                  ]),
                ]),
              ),
              const SizedBox(height: 12),
              Row(children: [
                Expanded(child: _Metric(Icons.track_changes, tr('accuracy'), '${d['accuracy'] ?? 0}%')),
                const SizedBox(width: 10),
                Expanded(child: _Metric(Icons.timer_outlined, tr('timeSpent'), _timeText((d['timeTakenSeconds'] as num?) ?? 0))),
              ]),
              if (((d['pending'] as num?) ?? 0) > 0) ...[
                const SizedBox(height: 12),
                _Note(Icons.hourglass_top_rounded, tr('pendingEvalN', {'n': '${d['pending']}'})),
              ],
              if (d['answersVisible'] == false) ...[
                const SizedBox(height: 12),
                _Note(Icons.lock_outline_rounded, tr('answersHidden')),
              ],
              if (isDoc && paper != null) ...[
                const SizedBox(height: 12),
                _PaperFiles(testId: '${d['testId']}', paper: paper),
                if (d['downloads'] is Map) HardCopyPanel(testId: '${d['testId']}', light: (d['downloads'] as Map).cast<String, dynamic>()),
              ],
              if (d['canRetake'] == true) ...[
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: () => _retake(context, '${d['testId']}'),
                  style: FilledButton.styleFrom(backgroundColor: kOrange, minimumSize: const Size.fromHeight(46)),
                  icon: const Icon(Icons.replay),
                  label: Text(tr('retakeTest'), style: const TextStyle(fontWeight: FontWeight.w800)),
                ),
              ],
              if (((d['weakTopics'] as List?) ?? const []).isNotEmpty) ...[
                SectionTitle(tr('weakTopicsTitle')),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Wrap(spacing: 8, runSpacing: 8, children: [
                      for (final w in (d['weakTopics'] as List).cast<Map<String, dynamic>>())
                        Chip(
                          visualDensity: VisualDensity.compact,
                          backgroundColor: kTintRed,
                          side: BorderSide.none,
                          label: Text('${loc(w['name'])} · ${w['accuracy']}%', style: const TextStyle(color: Color(0xFFB91C1C), fontWeight: FontWeight.w700, fontSize: 12.5)),
                        ),
                    ]),
                  ),
                ),
              ],
              if (bySubject.isNotEmpty) ...[
                SectionTitle(tr('subjectWise')),
                _PerfCard(bySubject),
              ],
              if (((d['byChapter'] as List?) ?? const []).length > 1) ...[
                SectionTitle(tr('chapterWise')),
                _PerfCard((d['byChapter'] as List).cast<Map<String, dynamic>>()),
              ],
              if (((d['byTopic'] as List?) ?? const []).length > 1) ...[
                SectionTitle(tr('topicWise')),
                _PerfCard((d['byTopic'] as List).cast<Map<String, dynamic>>()),
              ],
              SectionTitle(tr('reviewAnswers')),
              if (isDoc)
                Card(child: Column(children: [for (var i = 0; i < review.length; i++) _DocReviewRow(index: i, item: review[i])]))
              else
                for (var i = 0; i < review.length; i++) ...[
                  _ReviewCard(index: i, item: review[i]),
                  const SizedBox(height: 10),
                ],
            ],
          );
        },
      ),
    );
  }
}

Future<void> _retake(BuildContext context, String testId) async {
  final nav = Navigator.of(context);
  final messenger = ScaffoldMessenger.of(context);
  try {
    final data = (await Api.instance.get('/student/tests/$testId/start'))['data'] as Map<String, dynamic>;
    nav.pushReplacement(MaterialPageRoute(builder: (_) => testScreenFor(data)));
  } on ApiException catch (e) {
    messenger.showSnackBar(SnackBar(content: Text(e.message)));
  }
}

class _PerfCard extends StatelessWidget {
  const _PerfCard(this.rows);
  final List<Map<String, dynamic>> rows;

  @override
  Widget build(BuildContext context) {
    final sorted = [...rows]..sort((a, b) => (a['accuracy'] as num).compareTo(b['accuracy'] as num));
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(children: [for (final r in sorted) _SubjectRow(r)]),
      ),
    );
  }
}

class _Metric extends StatelessWidget {
  const _Metric(this.icon, this.label, this.value);
  final IconData icon;
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(children: [
            Icon(icon, color: kOrange),
            const SizedBox(width: 10),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(value, style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
                Text(label, style: TextStyle(fontSize: 12, color: kMuted)),
              ]),
            ),
          ]),
        ),
      );
}

class _SubjectRow extends StatelessWidget {
  const _SubjectRow(this.row);
  final Map<String, dynamic> row;

  @override
  Widget build(BuildContext context) {
    final acc = (row['accuracy'] as num).toInt();
    final attempted = (row['correct'] as num) + (row['wrong'] as num);
    final color = attempted == 0 ? kMuted : (acc >= 70 ? const Color(0xFF059669) : (acc < 40 ? Colors.red : const Color(0xFFD97706)));
    final tag = attempted == 0 ? tr('notAttempted') : (acc >= 70 ? tr('strong') : (acc < 40 ? tr('weak') : tr('average')));
    final label = row['name'] ?? row['subject'];
    final name = label == null ? tr('otherSubjects') : loc(label);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 7),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Expanded(child: Text(name, style: const TextStyle(fontWeight: FontWeight.w700))),
          Text(tag, style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: 12)),
        ]),
        const SizedBox(height: 4),
        ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: attempted == 0 ? 0 : acc / 100, minHeight: 6, color: color, backgroundColor: kTintSlate)),
        const SizedBox(height: 3),
        Text('${row['correct']}/${row['total']} ${tr('correct').toLowerCase()} · ${tr('accuracy').toLowerCase()} $acc%', style: TextStyle(fontSize: 11.5, color: kMuted)),
      ]),
    );
  }
}

class _Pill extends StatelessWidget {
  const _Pill(this.label, this.value, this.color);
  final String label;
  final String value;
  final Color color;

  @override
  Widget build(BuildContext context) => Column(children: [
        Text(value, style: TextStyle(color: color, fontSize: 22, fontWeight: FontWeight.w900)),
        Text(label, style: const TextStyle(color: Colors.white70, fontSize: 12)),
      ]);
}

class _ReviewCard extends StatelessWidget {
  const _ReviewCard({required this.index, required this.item});
  final int index;
  final Map<String, dynamic> item;

  Set<int> _ints(dynamic v) => v is List ? v.whereType<num>().map((e) => e.toInt()).toSet() : (v is num ? {v.toInt()} : <int>{});

  @override
  Widget build(BuildContext context) {
    final type = (item['type'] as String?) ?? 'mcq';
    final options = ((item['options'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final response = item.containsKey('response') ? item['response'] : item['selected'];
    final correctSet = type == 'multi' ? _ints(item['correctIndexes']) : _ints(item['correctIndex']);
    final chosen = _ints(response);
    String status = item['status'] as String? ?? '';
    if (status.isEmpty) {
      status = response == null ? 'skipped' : (chosen.length == 1 && correctSet.contains(chosen.first) ? 'correct' : 'wrong');
    }
    final label = status == 'skipped' ? tr('skipped') : status == 'pending' ? tr('pendingEval') : (status == 'correct' ? tr('correct') : tr('wrong'));
    final statusColor = status == 'skipped' || status == 'pending' ? kMuted : (status == 'correct' ? const Color(0xFF059669) : Colors.red);
    final explanation = loc(item['explanation']);
    final passage = loc(item['passage']);
    final image = (item['image'] as String?) ?? '';
    final awarded = item['awarded'] as num?;
    final pairs = ((item['pairs'] as List?) ?? const []).cast<Map<String, dynamic>>();

    Widget optionRow(int i) => Container(
          width: double.infinity,
          margin: const EdgeInsets.only(bottom: 6),
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          decoration: BoxDecoration(
            color: correctSet.contains(i) ? kTintGreen : (chosen.contains(i) ? kTintRed : kSurface),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Row(children: [
            Expanded(child: Text('${String.fromCharCode(65 + i)}.  ${loc(options[i])}')),
            if (correctSet.contains(i)) const Icon(Icons.check_circle, size: 18, color: Color(0xFF059669)),
            if (chosen.contains(i) && !correctSet.contains(i)) const Icon(Icons.cancel, size: 18, color: Colors.red),
          ]),
        );

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(children: [
              Text('Q${index + 1}', style: const TextStyle(fontWeight: FontWeight.w800, color: kBrand)),
              if (item['topic'] != null) Expanded(child: Padding(padding: const EdgeInsets.only(left: 8), child: Text(loc(item['topic']), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: kMuted)))) else const Spacer(),
              if (awarded != null) Padding(padding: const EdgeInsets.only(right: 8), child: Text(tr('marksGot', {'n': (awarded > 0 ? '+' : '') + fmtNum(awarded)}), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: statusColor))),
              Text(label, style: TextStyle(fontWeight: FontWeight.w800, color: statusColor)),
            ]),
            const SizedBox(height: 6),
            if (passage.isNotEmpty) Container(width: double.infinity, margin: const EdgeInsets.only(bottom: 8), padding: const EdgeInsets.all(10), decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(8)), child: Text(passage, style: const TextStyle(fontSize: 13.5, height: 1.4))),
            Text(loc(item['question']), style: const TextStyle(fontWeight: FontWeight.w600, height: 1.4)),
            if (image.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: ClipRRect(borderRadius: BorderRadius.circular(8), child: Image.network(resolveUrl(image), errorBuilder: (_, _, _) => const SizedBox.shrink()))),
            const SizedBox(height: 10),
            if (type == 'fill') ...[
              Text('${tr('yourAnswer')}: ${response is String && response.isNotEmpty ? response : tr('notAnswered2')}', style: TextStyle(fontWeight: FontWeight.w600, color: statusColor)),
              const SizedBox(height: 4),
              Text('${tr('correctAnswer')}: ${((item['answers'] as List?) ?? const []).join(' / ')}', style: const TextStyle(fontWeight: FontWeight.w600, color: Color(0xFF059669))),
            ] else if (type == 'match') ...[
              for (var i = 0; i < pairs.length; i++)
                Container(
                  width: double.infinity,
                  margin: const EdgeInsets.only(bottom: 6),
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
                  decoration: BoxDecoration(
                    color: (response is List && i < response.length && response[i] == i) ? kTintGreen : kTintRed,
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${loc(pairs[i]['left'])}  →  ${loc(pairs[i]['right'])}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    if (response is List && i < response.length && response[i] != null && response[i] != i)
                      Text('${tr('yourAnswer')}: ${loc(pairs[(response[i] as num).toInt()]['right'])}', style: const TextStyle(fontSize: 12.5, color: Colors.red)),
                  ]),
                ),
            ] else
              for (var i = 0; i < options.length; i++) optionRow(i),
            if (explanation.isNotEmpty) ...[
              const SizedBox(height: 4),
              Text('${tr('explanation')}: $explanation', style: TextStyle(color: kMuted, fontSize: 13)),
            ],
          ],
        ),
      ),
    );
  }
}

class _Note extends StatelessWidget {
  const _Note(this.icon, this.text);
  final IconData icon;
  final String text;
  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(12)),
        child: Row(children: [Icon(icon, color: kOrange, size: 20), const SizedBox(width: 10), Expanded(child: Text(text, style: const TextStyle(height: 1.4)))]),
      );
}

/// Buttons for the original paper, answer key, solutions and extra material (each opens only what the server allows)
class _PaperFiles extends StatelessWidget {
  const _PaperFiles({required this.testId, required this.paper});
  final String testId;
  final Map<String, dynamic> paper;

  List<Map<String, dynamic>> _list(String k) => ((paper[k] as List?) ?? const []).map((e) => (e as Map).cast<String, dynamic>()).toList();

  @override
  Widget build(BuildContext context) {
    final groups = [
      ('paper', 'files', Icons.description_outlined, tr('questionPaper')),
      ('key', 'keyFiles', Icons.key_rounded, tr('answerKeyFile')),
      ('solution', 'solutionFiles', Icons.menu_book_rounded, tr('solutionFile')),
      ('extra', 'extraFiles', Icons.library_books_outlined, tr('extraMaterial')),
    ];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Wrap(spacing: 8, runSpacing: 8, children: [
          for (final g in groups)
            if (_list(g.$2).isNotEmpty)
              OutlinedButton.icon(
                onPressed: () => openProtectedFiles(context, testId: testId, group: g.$1, files: _list(g.$2), title: g.$4),
                icon: Icon(g.$3, size: 18),
                label: Text(g.$4),
              ),
        ]),
      ),
    );
  }
}

/// Submitted, but the institute shows results later
class _PendingResult extends StatelessWidget {
  const _PendingResult({required this.data, required this.justFinished, this.paper});
  final Map<String, dynamic> data;
  final bool justFinished;
  final Map<String, dynamic>? paper;

  @override
  Widget build(BuildContext context) {
    final ends = parseDate(data['endsAt']);
    final when = data['resultMode'] == 'after_end' && ends != null ? tr('resultAfter', {'t': fmtDateTime(ends)}) : tr('resultByInstitute');
    return PageList(children: [
      const SizedBox(height: 8),
      Container(
        padding: const EdgeInsets.all(22),
        decoration: BoxDecoration(gradient: LinearGradient(colors: [kBrand, kInk]), borderRadius: BorderRadius.circular(18)),
        child: Column(children: [
          const Icon(Icons.verified_rounded, color: Colors.white, size: 44),
          const SizedBox(height: 8),
          if (justFinished) Text(tr('testSubmitted'), style: TextStyle(color: kPeachStrong, fontWeight: FontWeight.w600)),
          Text(loc((data['test'] as Map)['title']), textAlign: TextAlign.center, style: const TextStyle(color: Colors.white, fontSize: 16, fontWeight: FontWeight.w700)),
          const SizedBox(height: 10),
          Text(tr('resultPending'), style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w900)),
          const SizedBox(height: 4),
          Text(when, textAlign: TextAlign.center, style: TextStyle(color: kPeachStrong)),
        ]),
      ),
      if (paper != null) ...[const SizedBox(height: 12), _PaperFiles(testId: '${data['testId']}', paper: paper!)],
      if (data['downloads'] is Map) HardCopyPanel(testId: '${data['testId']}', light: (data['downloads'] as Map).cast<String, dynamic>()),
    ]);
  }
}

/// One answer-sheet line of an original-paper test: number, your answer, correct answer
class _DocReviewRow extends StatelessWidget {
  const _DocReviewRow({required this.index, required this.item});
  final int index;
  final Map<String, dynamic> item;

  @override
  Widget build(BuildContext context) {
    final status = '${item['status'] ?? ''}';
    final r = item['response'];
    final c = item['correctIndex'];
    String letter(dynamic v) => v is num ? String.fromCharCode(65 + v.toInt()) : '-';
    final color = status == 'correct' ? const Color(0xFF059669) : status == 'wrong' ? Colors.red : kMuted;
    final label = status == 'correct' ? tr('correct') : status == 'wrong' ? tr('wrong') : status == 'pending' ? tr('pendingEval') : tr('skipped');
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 9),
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: kTintSlate))),
      child: Row(children: [
        SizedBox(width: 48, child: Text('${item['paperNo'] ?? index + 1}.', style: const TextStyle(fontWeight: FontWeight.w800))),
        Expanded(child: Text('${tr('yourAnswer')}: ${letter(r)}', style: TextStyle(fontWeight: FontWeight.w700, color: r == null ? kMuted : color))),
        if (c is num) Expanded(child: Text('${tr('correctAnswer')}: ${letter(c)}', style: const TextStyle(fontWeight: FontWeight.w700, color: Color(0xFF059669)))),
        Text(label, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: color)),
      ]),
    );
  }
}
