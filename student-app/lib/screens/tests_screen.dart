import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/screen_protection.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import '../widgets/ui_kit.dart';
import 'result_screen.dart';
import 'document_test_screen.dart';
import 'hard_copy.dart';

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
  String? _tab; // available | upcoming | completed | missed (null = choose automatically)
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
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => SecureScreen(child: ResultScreen(attemptId: id!))));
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
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => testScreenFor(data)));
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
    if (mounted) setState(() => _reload++);
  }

  /// Which tab a test belongs to. Uses only the flags the server already computed (no timing logic here).
  static String tabOf(Map<String, dynamic> t) {
    if (t['attempted'] == true) return 'completed';
    if (t['closed'] == true) return 'missed';
    if (t['upcoming'] == true) return 'upcoming';
    return 'available';
  }

  @override
  Widget build(BuildContext context) {
    return AsyncView<List<Map<String, dynamic>>>(
      key: ValueKey(_reload),
      load: _load,
      builder: (context, all) {
        final byType = all.where((t) => _category == null || t['type'] == _category).toList();
        final counts = <String, int>{for (final k in ['available', 'upcoming', 'completed', 'missed']) k: byType.where((t) => tabOf(t) == k).length};
        // open the tab that has something to do: available first, then upcoming
        final tab = _tab ?? (counts['available']! > 0 ? 'available' : counts['upcoming']! > 0 ? 'upcoming' : 'completed');
        final tests = byType.where((t) => tabOf(t) == tab).toList();
        // upcoming: soonest first (other tabs keep the server order, newest first)
        if (tab == 'upcoming') {
          tests.sort((a, b) => (parseDate(a['scheduledAt']) ?? DateTime(2100)).compareTo(parseDate(b['scheduledAt']) ?? DateTime(2100)));
        }
        final empty = {
          'available': (Icons.event_available_rounded, tr('noAvailableTests')),
          'upcoming': (Icons.schedule_rounded, tr('noUpcomingTests')),
          'completed': (Icons.fact_check_outlined, tr('noCompletedTests')),
          'missed': (Icons.verified_rounded, tr('noMissedTests')),
        }[tab]!;
        return PageList(
          children: [
            const SizedBox(height: 6),
            PillTabs<String>(
              options: {'available': tr('tab_available'), 'upcoming': tr('tab_upcomingT'), 'completed': tr('tab_completedT'), 'missed': tr('tab_missed')},
              counts: counts,
              value: tab,
              onChanged: (v) => setState(() => _tab = v),
            ),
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
                      onSelected: (_) => setState(() => _category = c),
                    ),
                  ),
              ]),
            ),
            const SizedBox(height: 12),
            if (tests.isEmpty) Card(child: EmptyState(icon: empty.$1, title: empty.$2)),
            for (final t in tests) ...[_TestCard(test: t, tab: tab, onTap: () => _open(t), onRetake: () => _open(t, retake: true)), const SizedBox(height: 10)],
          ],
        );
      },
    );
  }
}

class _TestCard extends StatelessWidget {
  const _TestCard({required this.test, required this.tab, required this.onTap, required this.onRetake});
  final Map<String, dynamic> test;
  final String tab;
  final VoidCallback onTap;
  final VoidCallback onRetake;

  @override
  Widget build(BuildContext context) {
    final t = test;
    final done = tab == 'completed';
    final open = tab == 'available' && t['available'] == true;
    final missed = tab == 'missed';
    final when = parseDate(t['scheduledAt']);
    final ends = parseDate(t['endsAt']);
    final color = _typeColor[t['type']] ?? kOrange;
    final total = (t['totalMarks'] as num);
    final score = t['score'] as num?; // null while the institute holds the result back
    final pct = done && total > 0 && score != null ? (score / total * 100).round() : null;
    final accent = done ? kSuccess : missed ? kMuted : kBrand;

    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(kRadius),
        onTap: (done || open) ? onTap : null,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                // date badge (or an icon when the test has no fixed start)
                Container(
                  width: 52,
                  padding: const EdgeInsets.symmetric(vertical: 7),
                  decoration: BoxDecoration(color: accent.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(kRadiusSmall)),
                  child: when != null
                      ? Column(children: [
                          Text(DateFormat('MMM').format(when).toUpperCase(), style: TextStyle(fontSize: 11, fontWeight: FontWeight.w800, color: accent)),
                          Text('${when.day}', style: TextStyle(fontSize: 21, fontWeight: FontWeight.w900, color: accent, height: 1.1)),
                        ])
                      : Icon(done ? Icons.task_alt_rounded : missed ? Icons.event_busy_rounded : Icons.bolt_rounded, color: accent, size: 28),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Wrap(spacing: 6, runSpacing: 4, children: [
                      StatusPill(_typeLabel(t['type'] as String?), color: color),
                      if (missed) StatusPill(tr('tab_missed'), color: kError, icon: Icons.event_busy_rounded),
                      if (done) StatusPill(tr('completed'), color: kSuccess, icon: Icons.check_rounded),
                    ]),
                    const SizedBox(height: 6),
                    Text(loc(t['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: kInk, height: 1.25)),
                    const SizedBox(height: 6),
                    // facts: questions, duration, maximum marks (and sections when there are several)
                    Wrap(spacing: 12, runSpacing: 4, children: [
                      _Fact(Icons.help_outline_rounded, tr('questionsCount', {'n': '${t['questionCount']}'})),
                      _Fact(Icons.timer_outlined, _duration(t['durationMinutes'] as num)),
                      _Fact(Icons.star_outline_rounded, tr('maxMarksN', {'n': fmtNum(total)})),
                      if (((t['sections'] as List?)?.length ?? 0) > 1) _Fact(Icons.view_agenda_outlined, tr('sectionsInfo', {'n': '${(t['sections'] as List).length}'})),
                    ]),
                  ]),
                ),
              ]),
              const SizedBox(height: 12),
              if (done) ...[
                Row(children: [
                  Expanded(
                    child: score == null
                        ? Text(tr('resultPending'), style: const TextStyle(fontSize: 13.5, fontWeight: FontWeight.w800, color: kWarning))
                        : Row(children: [
                            Text('${pct ?? 0}%', style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: kSuccess)),
                            const SizedBox(width: 8),
                            Text('${fmtNum(score)} / ${fmtNum(total)}', style: TextStyle(fontSize: 13, color: kMuted, fontWeight: FontWeight.w600)),
                          ]),
                  ),
                  if (((t['maxAttempts'] as num?) ?? 1) > 1) Text(tr('attemptsUsed', {'a': '${t['attemptsUsed']}', 'b': '${t['maxAttempts']}'}), style: TextStyle(fontSize: 11.5, color: kMuted)),
                ]),
                const SizedBox(height: 10),
                Row(children: [
                  Expanded(child: OutlinedButton.icon(onPressed: onTap, style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(44)), icon: const Icon(Icons.insights_rounded, size: 18), label: Text(tr('viewResult')))),
                  if (t['canRetake'] == true) ...[
                    const SizedBox(width: 10),
                    Expanded(child: FilledButton.icon(onPressed: onRetake, style: FilledButton.styleFrom(backgroundColor: kOrange, minimumSize: const Size.fromHeight(44)), icon: const Icon(Icons.replay_rounded, size: 18), label: Text(tr('retake')))),
                  ],
                ]),
              ] else if (open) ...[
                if (ends != null)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: LiveCountdown(target: ends, builder: (_, left) => _Fact(Icons.hourglass_bottom_rounded, tr('endsIn', {'t': shortDuration(left)}), color: kError)),
                  ),
                FilledButton.icon(onPressed: onTap, style: FilledButton.styleFrom(backgroundColor: kOrange, minimumSize: const Size.fromHeight(46)), icon: const Icon(Icons.play_arrow_rounded), label: Text(tr('startTest'))),
              ] else if (missed)
                _Fact(Icons.event_busy_rounded, tr('missedOn', {'d': ends != null ? fmtDateTime(ends) : '—'}), color: kError)
              else
                // upcoming: countdown to the start; the paper is only sent by the server once the test opens
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                  decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(kRadiusSmall)),
                  child: when != null
                      ? LiveCountdown(
                          target: when,
                          builder: (_, left) => Row(children: [
                            const Icon(Icons.schedule_rounded, size: 18, color: kBrand),
                            const SizedBox(width: 8),
                            Expanded(child: Text(tr('startsIn', {'t': shortDuration(left)}), style: const TextStyle(fontWeight: FontWeight.w800, color: kBrand))),
                            Flexible(child: Text(fmtDateTime(when), textAlign: TextAlign.end, style: TextStyle(fontSize: 12, color: kMuted))),
                          ]),
                        )
                      : Text(tr('notOpenYet'), style: const TextStyle(fontWeight: FontWeight.w700, color: kBrand)),
                ),
              // hard copy of an original paper, released by the admin after the scheduled end time
              if ((t['downloads'] as Map?)?['available'] == true)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: TextButton.icon(
                    onPressed: () => showHardCopySheet(context, testId: '${t['_id']}', light: (t['downloads'] as Map).cast<String, dynamic>(), title: loc(t['title'])),
                    icon: const Icon(Icons.print_rounded, size: 18),
                    label: Text(tr('hcTitle')),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact(this.icon, this.text, {Color? color}) : _color = color;
  final IconData icon;
  final String text;
  final Color? _color;
  Color get color => _color ?? kMuted;

  @override
  Widget build(BuildContext context) => Row(mainAxisSize: MainAxisSize.min, children: [
        Icon(icon, size: 15, color: color),
        const SizedBox(width: 4),
        Flexible(child: Text(text, style: TextStyle(fontSize: 12.8, color: color, fontWeight: color == kMuted ? FontWeight.w500 : FontWeight.w700))),
      ]);
}
