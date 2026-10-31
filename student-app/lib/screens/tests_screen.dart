import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import 'result_screen.dart';
import 'take_test_screen.dart';

String _typeLabel(String? t) => tr('testType_${t ?? 'subject'}');

const _typeColor = {
  'daily': Color(0xFF7C3AED),
  'subject': Color(0xFFD97706),
  'full_length': Color(0xFFDC2626),
  'mains_mock': Color(0xFF0284C7),
  'pyq': Color(0xFF059669),
};

String _duration(num minutes) {
  if (minutes < 60) return tr('minutes', {'n': '${minutes.toInt()}'});
  final h = minutes / 60;
  return tr('hours', {'n': h == h.roundToDouble() ? '${h.toInt()}' : h.toStringAsFixed(1)});
}

class TestsScreen extends StatefulWidget {
  const TestsScreen({super.key});

  @override
  State<TestsScreen> createState() => _TestsScreenState();
}

class _TestsScreenState extends State<TestsScreen> {
  int _reload = 0;
  bool _completed = false;
  String? _category; // null = all test types

  Future<List<Map<String, dynamic>>> _load() async =>
      ((await Api.instance.get('/student/tests'))['data'] as List).cast<Map<String, dynamic>>();

  Future<void> _open(Map<String, dynamic> t, {bool retake = false}) async {
    if (t['attempted'] == true && !retake) {
      var id = t['lastAttemptId'] as String?;
      if (id == null) {
        final attempts = (await Api.instance.get('/student/attempts'))['data'] as List;
        final a = attempts.cast<Map<String, dynamic>>().firstWhere((x) => (x['test'] as Map?)?['_id'] == t['_id'], orElse: () => {});
        id = a['_id'] as String?;
      }
      if (id == null || !mounted) return;
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => ResultScreen(attemptId: id!)));
      if (mounted) setState(() => _reload++);
      return;
    }
    final go = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(loc(t['title'])),
        content: Text(
          '${tr('questionsCount', {'n': '${t['questionCount']}'})} · ${_duration(t['durationMinutes'] as num)} · ${tr('marksN', {'n': fmtNum(t['totalMarks'] as num)})}\n\n'
          '${(t['negativeMarking'] as num) > 0 ? '${tr('negativeInfo', {'p': fmtNum((t['negativeMarking'] as num) * 100)})}\n' : ''}'
          '${((t['maxAttempts'] as num?) ?? 1) > 1 ? tr('attemptsAllowed', {'n': '${t['maxAttempts']}'}) : tr('attemptOnce')}',
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('cancel'))),
          FilledButton(style: FilledButton.styleFrom(minimumSize: const Size(110, 42)), onPressed: () => Navigator.pop(ctx, true), child: Text(tr('startTest'))),
        ],
      ),
    );
    if (go != true || !mounted) return;
    try {
      final data = (await Api.instance.get('/student/tests/${t['_id']}/start'))['data'] as Map<String, dynamic>;
      if (!mounted) return;
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => TakeTestScreen(test: data)));
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
    if (mounted) setState(() => _reload++);
  }

  @override
  Widget build(BuildContext context) {
    return AsyncView<List<Map<String, dynamic>>>(
      key: ValueKey(_reload),
      load: _load,
      builder: (context, all) {
        final tests = all.where((t) => (t['attempted'] == true) == _completed && (_category == null || t['type'] == _category)).toList();
        return PageList(
          children: [
            const SizedBox(height: 6),
            PillTabs<bool>(options: {false: tr('upcoming'), true: tr('completed')}, value: _completed, onChanged: (v) => setState(() => _completed = v)),
            const SizedBox(height: 10),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(children: [
                for (final c in const [null, 'full_length', 'subject', 'daily', 'pyq', 'mains_mock'])
                  Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: FilterChip(
                      visualDensity: VisualDensity.compact,
                      showCheckmark: false,
                      label: Text(c == null ? tr('all') : _typeLabel(c)),
                      selected: _category == c,
                      selectedColor: const Color(0xFFFFE4D0),
                      onSelected: (_) => setState(() => _category = c),
                    ),
                  ),
              ]),
            ),
            const SizedBox(height: 12),
            if (tests.isEmpty) Card(child: EmptyNote(_completed ? tr('noCompletedTests') : tr('noUpcomingTests'))),
            for (final t in tests) ...[_TestCard(test: t, onTap: () => _open(t), onRetake: () => _open(t, retake: true)), const SizedBox(height: 10)],
          ],
        );
      },
    );
  }
}

class _TestCard extends StatelessWidget {
  const _TestCard({required this.test, required this.onTap, required this.onRetake});
  final Map<String, dynamic> test;
  final VoidCallback onTap;
  final VoidCallback onRetake;

  @override
  Widget build(BuildContext context) {
    final t = test;
    final done = t['attempted'] == true;
    final open = t['available'] == true;
    final when = parseDate(t['scheduledAt']);
    final color = _typeColor[t['type']] ?? kOrange;
    final total = (t['totalMarks'] as num);
    final pct = done && total > 0 ? ((t['score'] as num) / total * 100).round() : null;

    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: (done || open) ? onTap : null,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 54,
                padding: const EdgeInsets.symmetric(vertical: 8),
                decoration: BoxDecoration(color: const Color(0xFFFFEDD9), borderRadius: BorderRadius.circular(12)),
                child: Column(children: [
                  Text(when != null ? DateFormat('MMM').format(when).toUpperCase() : tr('open').toUpperCase(), style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: kBrand)),
                  Text(when != null ? '${when.day}' : '●', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: kBrand)),
                ]),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(6)),
                      child: Text(_typeLabel(t['type'] as String?), style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w800)),
                    ),
                    const SizedBox(height: 6),
                    Text(loc(t['title']), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: kInk)),
                    const SizedBox(height: 3),
                    Text('${tr('questionsCount', {'n': '${t['questionCount']}'})}  •  ${_duration(t['durationMinutes'] as num)}${((t['sections'] as List?)?.length ?? 0) > 1 ? '  •  ${tr('sectionsInfo', {'n': '${(t['sections'] as List).length}'})}' : ''}', style: const TextStyle(color: kMuted, fontSize: 13)),
                    const SizedBox(height: 10),
                    if (done && t['canRetake'] == true)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 10),
                        child: FilledButton.icon(
                          onPressed: onRetake,
                          style: FilledButton.styleFrom(backgroundColor: kOrange, minimumSize: const Size.fromHeight(40)),
                          icon: const Icon(Icons.replay, size: 18),
                          label: Text(tr('retake'), style: const TextStyle(fontWeight: FontWeight.w800)),
                        ),
                      ),
                    if (done)
                      Row(children: [
                        Container(
                          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                          decoration: BoxDecoration(color: const Color(0xFFDCFCE7), borderRadius: BorderRadius.circular(8)),
                          child: Text(tr('completed'), style: const TextStyle(color: Color(0xFF15803D), fontSize: 12, fontWeight: FontWeight.w700)),
                        ),
                        const Spacer(),
                        Column(crossAxisAlignment: CrossAxisAlignment.end, children: [
                          Text('${pct ?? 0}%', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: Color(0xFF15803D))),
                          Text('${fmtNum(t['score'] as num)}/${fmtNum(total)}', style: const TextStyle(fontSize: 12, color: kMuted)),
                          if (((t['maxAttempts'] as num?) ?? 1) > 1) Text(tr('attemptsUsed', {'a': '${t['attemptsUsed']}', 'b': '${t['maxAttempts']}'}), style: const TextStyle(fontSize: 11, color: kMuted)),
                        ]),
                      ])
                    else if (open)
                      FilledButton(onPressed: onTap, style: FilledButton.styleFrom(backgroundColor: kOrange, minimumSize: const Size.fromHeight(40)), child: Text(tr('startTest'), style: const TextStyle(fontWeight: FontWeight.w800)))
                    else
                      OutlinedButton(
                        onPressed: null,
                        style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(40)),
                        child: Text(when != null ? tr('opensOn', {'d': fmtDateTime(when)}) : tr('notOpenYet')),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
