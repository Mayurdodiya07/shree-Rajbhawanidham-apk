import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import '../widgets/ui_kit.dart';
import 'study_timer_screen.dart' show hoursMin;

/// Performance analytics from the student's own results (only results they are allowed to see; nothing invented).
class AnalyticsScreen extends StatefulWidget {
  const AnalyticsScreen({super.key});

  @override
  State<AnalyticsScreen> createState() => _AnalyticsScreenState();
}

class _AnalyticsScreenState extends State<AnalyticsScreen> {
  String _period = 'weekly';

  String _tip(Map<String, dynamic> t) => switch (t['kind']) {
        'weak_topic' => tr('tipWeakTopic', {'t': loc(t['topic']), 'a': '${t['accuracy']}'}),
        'weak_subject' => tr('tipWeakSubject', {'s': loc(t['subject']), 'a': '${t['accuracy']}'}),
        'missed_tests' => tr('tipMissed', {'n': '${t['count']}'}),
        'study_time' => tr('tipStudyTime', {'w': hoursMin((t['weekMinutes'] as num) * 60), 't': hoursMin((t['targetMinutes'] as num) * 60)}),
        'score_drop' => tr('tipScoreDrop', {'p': '${t['by']}'}),
        'score_up' => tr('tipScoreUp', {'p': '${t['by']}'}),
        _ => tr('tipNoTests'),
      };

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('myPerformance')),
        body: AsyncView<Map<String, dynamic>>(
          load: () async => (await Api.instance.get('/student/analytics'))['data'] as Map<String, dynamic>,
          builder: (context, d) {
            final o = d['overall'] as Map<String, dynamic>;
            final c = d['completion'] as Map<String, dynamic>;
            final trend = (d['trend'] as List).cast<Map<String, dynamic>>();
            final bySubject = (d['bySubject'] as List).cast<Map<String, dynamic>>();
            final weakTopics = (d['weakTopics'] as List).cast<Map<String, dynamic>>();
            final strong = (d['strongTopics'] as List).cast<Map<String, dynamic>>();
            final study = d['study'] as Map<String, dynamic>;
            final rank = d['rank'] as Map<String, dynamic>?;
            final tips = (d['tips'] as List).cast<Map<String, dynamic>>();
            final periods = ((_period == 'weekly' ? d['weekly'] : d['monthly']) as List).cast<Map<String, dynamic>>();
            final hasTests = (o['tests'] as num) > 0;
            String pct(dynamic v) => v == null ? '—' : '${fmtNum(v as num)}%';
            return PageList(children: [
              if (!hasTests)
                EmptyState(icon: Icons.insights_rounded, title: tr('noResultsYet'), message: (o['resultPending'] as num) > 0 ? tr('resultsPendingN', {'n': '${o['resultPending']}'}) : tr('noResultsHint'))
              else ...[
                Row(children: [
                  Expanded(child: _Kpi(label: tr('avgScore'), value: pct(o['average']), icon: Icons.speed_rounded, color: kOrange)),
                  const SizedBox(width: 10),
                  Expanded(child: _Kpi(label: tr('highest'), value: pct(o['highest']), icon: Icons.emoji_events_rounded, color: kWarning)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: _Kpi(
                      label: tr('improvement'),
                      value: o['improvement'] == null ? '—' : '${(o['improvement'] as num) >= 0 ? '+' : ''}${fmtNum(o['improvement'] as num)}',
                      icon: (o['improvement'] as num? ?? 0) >= 0 ? Icons.trending_up_rounded : Icons.trending_down_rounded,
                      color: (o['improvement'] as num? ?? 0) >= 0 ? kSuccess : kError,
                    ),
                  ),
                ]),
                const SizedBox(height: 10),
                Row(children: [
                  Expanded(child: _Kpi(label: tr('testsTaken'), value: '${o['tests']}', icon: Icons.assignment_turned_in_rounded, color: kAccentBlue)),
                  const SizedBox(width: 10),
                  Expanded(child: _Kpi(label: tr('completionRate'), value: '${c['offered'] == 0 ? 0 : ((c['attempted'] as num) * 100 / (c['offered'] as num)).round().clamp(0, 100)}%', icon: Icons.donut_large_rounded, color: kAccentTeal)),
                  const SizedBox(width: 10),
                  Expanded(child: _Kpi(label: tr('missedTests'), value: '${c['missed']}', icon: Icons.event_busy_rounded, color: kError)),
                ]),
                if (rank != null) ...[
                  const SizedBox(height: 10),
                  Card(
                    child: ListTile(
                      leading: const IconBadge(Icons.leaderboard_rounded, color: kAccentPurple),
                      title: Text(tr('batchRank', {'p': '${rank['position']}', 'n': '${rank['of']}'}), style: const TextStyle(fontWeight: FontWeight.w800)),
                      subtitle: Text(tr('rankNote', {'t': fmtNum(rank['topAverage'] as num)})),
                    ),
                  ),
                ],
                AppSectionHeader(title: tr('scoreTrend'), icon: Icons.show_chart_rounded),
                _Panel(child: SizedBox(height: 180, child: CustomPaint(painter: _LinePainter(trend.map((x) => (x['percent'] as num).toDouble()).toList(), kOrange, kLine, kMuted), child: const SizedBox.expand()))),
                if (trend.isNotEmpty) Padding(padding: const EdgeInsets.only(top: 6), child: Text(tr('lastNTests', {'n': '${trend.length}'}), style: TextStyle(fontSize: 12, color: kMuted))),
                AppSectionHeader(title: tr('periodPerformance'), icon: Icons.calendar_view_week_rounded),
                PillTabs<String>(options: {'weekly': tr('weekly'), 'monthly': tr('monthly')}, value: _period, onChanged: (v) => setState(() => _period = v)),
                const SizedBox(height: 10),
                _Panel(
                  child: Column(children: [
                    for (final p in periods.reversed.take(8))
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 5),
                        child: Row(children: [
                          SizedBox(width: 78, child: Text(_period == 'monthly' ? DateFormat('MMM y').format(DateTime.parse('${p['period']}-01')) : '${p['period']}'.replaceFirst('-W', ' W'), style: TextStyle(fontSize: 12, color: kMuted))),
                          Expanded(child: ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: ((p['avgPercent'] as num) / 100).clamp(0.0, 1.0).toDouble(), minHeight: 10, color: kOrange))),
                          SizedBox(width: 70, child: Text('${fmtNum(p['avgPercent'] as num)}% · ${p['tests']}', textAlign: TextAlign.right, style: TextStyle(fontSize: 12, color: kInk))),
                        ]),
                      ),
                  ]),
                ),
                if (bySubject.isNotEmpty) ...[
                  AppSectionHeader(title: tr('subjectWise'), icon: Icons.menu_book_rounded),
                  _Panel(child: Column(children: [for (final s in bySubject) _AccRow(name: loc(s['name']), acc: (s['accuracy'] as num).toInt(), detail: '${s['correct']}/${s['correct'] + s['wrong']}', weak: s['weak'] == true)])),
                ],
                if (weakTopics.isNotEmpty) ...[
                  AppSectionHeader(title: tr('weakTopics'), icon: Icons.warning_amber_rounded, iconColor: kError),
                  _Panel(child: Column(children: [for (final t in weakTopics) _AccRow(name: loc(t['name']), acc: (t['accuracy'] as num).toInt(), detail: '${t['correct']}/${t['correct'] + t['wrong']}', weak: true)])),
                ],
                if (strong.isNotEmpty) ...[
                  AppSectionHeader(title: tr('strongTopics'), icon: Icons.verified_rounded, iconColor: kSuccess),
                  Wrap(spacing: 8, runSpacing: 8, children: [for (final t in strong) StatusPill('${loc(t['name'])} · ${t['accuracy']}%', color: kSuccess)]),
                ],
              ],
              AppSectionHeader(title: tr('studyHours30'), icon: Icons.timer_outlined),
              _Panel(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Row(children: [
                    Text(hoursMin(study['total30'] as num), style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: kInk)),
                    const SizedBox(width: 8),
                    Text(tr('inLast30'), style: TextStyle(color: kMuted)),
                    const Spacer(),
                    StatusPill(tr('streakN', {'n': '${study['streak']}'}), color: kError, icon: Icons.local_fire_department_rounded),
                  ]),
                  const SizedBox(height: 12),
                  SizedBox(height: 70, child: CustomPaint(painter: _BarPainter((study['last30'] as List).map((x) => ((x as Map)['seconds'] as num).toDouble()).toList(), kOrange), child: const SizedBox.expand())),
                ]),
              ),
              if ((d['practice'] as Map)['answered'] != 0) ...[
                const SizedBox(height: 10),
                Card(child: ListTile(leading: const IconBadge(Icons.fitness_center_rounded, color: kAccentBlue), title: Text(tr('practiceAccuracy', {'a': '${(d['practice'] as Map)['accuracy']}'})), subtitle: Text(tr('practiceAnswered', {'n': '${(d['practice'] as Map)['answered']}'})))),
              ],
              AppSectionHeader(title: tr('recommendations'), icon: Icons.lightbulb_outline_rounded, iconColor: kWarning),
              for (final t in tips)
                Container(
                  margin: const EdgeInsets.only(bottom: 8),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(kRadiusSmall)),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [const Icon(Icons.tips_and_updates_outlined, color: kOrange, size: 20), const SizedBox(width: 10), Expanded(child: Text(_tip(t), style: TextStyle(color: kInk, height: 1.35)))]),
                ),
            ]);
          },
        ),
      );
}

class _Panel extends StatelessWidget {
  const _Panel({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => Container(padding: const EdgeInsets.all(14), decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(kRadius), border: Border.all(color: kBorder)), child: child);
}

class _Kpi extends StatelessWidget {
  const _Kpi({required this.label, required this.value, required this.icon, required this.color});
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
          FittedBox(child: Text(value, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: kInk))),
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: kMuted)),
        ]),
      );
}

class _AccRow extends StatelessWidget {
  const _AccRow({required this.name, required this.acc, required this.detail, required this.weak});
  final String name;
  final int acc;
  final String detail;
  final bool weak;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(child: Text(name, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w600, color: kInk))),
            Text('$acc% · $detail', style: TextStyle(fontSize: 12.5, color: weak ? kError : kMuted, fontWeight: weak ? FontWeight.w700 : FontWeight.w500)),
          ]),
          const SizedBox(height: 4),
          ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: acc / 100, minHeight: 7, color: acc >= 75 ? kSuccess : (acc >= 50 ? kWarning : kError))),
        ]),
      );
}

/// Score % per test (0-100) with grid lines
class _LinePainter extends CustomPainter {
  _LinePainter(this.values, this.color, this.grid, this.label);
  final List<double> values;
  final Color color;
  final Color grid;
  final Color label;

  @override
  void paint(Canvas canvas, Size size) {
    const left = 30.0;
    final w = size.width - left - 6;
    final h = size.height - 12;
    final gp = Paint()..color = grid..strokeWidth = 1;
    for (final v in [0, 25, 50, 75, 100]) {
      final y = 6 + h - h * v / 100;
      canvas.drawLine(Offset(left, y), Offset(size.width, y), gp);
      final tp = TextPainter(text: TextSpan(text: '$v', style: TextStyle(fontSize: 9.5, color: label)), textDirection: TextDirection.ltr)..layout();
      tp.paint(canvas, Offset(left - tp.width - 6, y - tp.height / 2));
    }
    if (values.isEmpty) return;
    final pts = <Offset>[for (var i = 0; i < values.length; i++) Offset(left + (values.length == 1 ? w / 2 : w * i / (values.length - 1)), 6 + h - h * values[i].clamp(0, 100) / 100)];
    final path = Path()..moveTo(pts.first.dx, pts.first.dy);
    for (final p in pts.skip(1)) {
      path.lineTo(p.dx, p.dy);
    }
    final fill = Path.from(path)
      ..lineTo(pts.last.dx, 6 + h)
      ..lineTo(pts.first.dx, 6 + h)
      ..close();
    canvas.drawPath(fill, Paint()..color = color.withValues(alpha: 0.12));
    canvas.drawPath(path, Paint()..color = color..strokeWidth = 2.5..style = PaintingStyle.stroke..strokeJoin = StrokeJoin.round);
    for (final p in pts) {
      canvas.drawCircle(p, 3.5, Paint()..color = color);
    }
  }

  @override
  bool shouldRepaint(_LinePainter old) => old.values != values || old.color != color;
}

class _BarPainter extends CustomPainter {
  _BarPainter(this.values, this.color);
  final List<double> values;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    if (values.isEmpty) return;
    final maxV = math.max(values.reduce(math.max), 1800.0);
    final bw = size.width / values.length;
    final p = Paint()..color = color;
    for (var i = 0; i < values.length; i++) {
      final h = size.height * values[i] / maxV;
      canvas.drawRRect(RRect.fromRectAndRadius(Rect.fromLTWH(i * bw + bw * 0.15, size.height - math.max(h, 1.5), bw * 0.7, math.max(h, 1.5)), const Radius.circular(2)), p);
    }
  }

  @override
  bool shouldRepaint(_BarPainter old) => old.values != values;
}
