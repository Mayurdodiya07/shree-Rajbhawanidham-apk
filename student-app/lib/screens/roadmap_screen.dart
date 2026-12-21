import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../widgets/subject_badge.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import 'syllabus_view.dart';

const _yearColors = {1: Color(0xFF0284C7), 2: Color(0xFFD97706), 3: Color(0xFF059669)};

class _RoadmapData {
  _RoadmapData(this.quarters, this.batch, this.done, this.plan);
  final List<Map<String, dynamic>> quarters;
  final Map<String, dynamic>? batch;
  final Set<String> done; // "quarterId:topicId" ticked off by the student
  final Map<String, List<Map<String, dynamic>>> plan; // quarterId -> items planned by the admin (syllabus topics / tests)
}

class RoadmapScreen extends StatefulWidget {
  const RoadmapScreen({super.key});

  @override
  State<RoadmapScreen> createState() => _RoadmapScreenState();
}

class _RoadmapScreenState extends State<RoadmapScreen> {
  int _year = 1;
  bool _syllabus = false;

  Future<_RoadmapData> _load() async {
    final res = await Future.wait([
      Api.instance.get('/student/roadmap'),
      Api.instance.get('/student/roadmap/progress').catchError((_) => <String, dynamic>{'data': <dynamic>[]}),
      Api.instance.get('/student/roadmap/plan').catchError((_) => <String, dynamic>{'data': <dynamic>[]}),
    ]);
    final plan = <String, List<Map<String, dynamic>>>{
      for (final q in (res[2]['data'] as List).cast<Map<String, dynamic>>()) '${q['_id']}': (q['items'] as List).cast<Map<String, dynamic>>(),
    };
    return _RoadmapData((res[0]['data'] as List).cast<Map<String, dynamic>>(), res[0]['batch'] as Map<String, dynamic>?, ((res[1]['data'] as List).cast<String>()).toSet(), plan);
  }

  /// Ticks a planned syllabus topic; the same topic in other periods follows because completion is per topic.
  Future<void> _togglePlan(_RoadmapData data, Map<String, dynamic> item) async {
    final topicId = (item['topic'] as Map)['_id'];
    final was = item['done'] == true;
    void apply(bool v) {
      for (final list in data.plan.values) {
        for (final i in list) {
          if (i['topic'] is Map && (i['topic'] as Map)['_id'] == topicId) i['done'] = v;
        }
      }
    }

    setState(() => apply(!was));
    try {
      await Api.instance.put('/student/syllabus/topics/$topicId', {'done': !was});
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => apply(was));
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  List<Widget> _planWidgets(_RoadmapData data, Map<String, dynamic> q, Color color) {
    final items = data.plan['${q['_id']}'] ?? const <Map<String, dynamic>>[];
    if (items.isEmpty) return const [];
    final out = <Widget>[];
    for (final m in [0, 1, 2, 3]) {
      final inMonth = items.where((i) => i['month'] == m).toList();
      if (inMonth.isEmpty) continue;
      final weeks = {for (final i in inMonth) i['week'] as int}.toList()..sort();
      out.add(Padding(
        padding: const EdgeInsets.only(top: 12, bottom: 2),
        child: Text(m == 0 ? tr('wholeQuarter') : tr('monthN', {'n': '$m'}), style: TextStyle(fontWeight: FontWeight.w900, color: color)),
      ));
      for (final w in weeks) {
        if (m != 0) {
          out.add(Padding(padding: const EdgeInsets.only(top: 4), child: Text(w == 0 ? tr('wholeMonth') : tr('weekN', {'n': '$w'}), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: kMuted))));
        }
        for (final i in inMonth.where((x) => x['week'] == w)) {
          out.add(_PlanRow(item: i, color: color, onToggle: i['kind'] == 'test' ? null : () => _togglePlan(data, i)));
        }
      }
    }
    return out;
  }

  int _planTotal(_RoadmapData d, Map<String, dynamic> q) => (d.plan['${q['_id']}'] ?? const []).length;
  int _planDone(_RoadmapData d, Map<String, dynamic> q) => (d.plan['${q['_id']}'] ?? const []).where((i) => i['done'] == true).length;

  Future<void> _toggle(_RoadmapData data, Map<String, dynamic> q, Map<String, dynamic> t) async {
    final key = '${q['_id']}:${t['_id']}';
    final was = data.done.contains(key);
    setState(() => was ? data.done.remove(key) : data.done.add(key));
    try {
      await Api.instance.put('/student/roadmap/${q['_id']}/topics/${t['_id']}', {'done': !was});
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => was ? data.done.add(key) : data.done.remove(key));
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  /// How far through the programme year the batch is, based on the batch start date (0..1).
  double? _timeline(Map<String, dynamic>? batch, int year) {
    final start = parseDate(batch?['startDate']);
    if (start == null) return null;
    final months = DateTime.now().difference(start).inDays / 30.4375;
    return ((months - 12 * (year - 1)) / 12).clamp(0.0, 1.0);
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
          child: PillTabs<bool>(options: {false: tr('tabPlan'), true: tr('tabSyllabus')}, value: _syllabus, onChanged: (v) => setState(() => _syllabus = v)),
        ),
        Expanded(child: _syllabus ? const SyllabusView() : _planBody(context)),
      ],
    );
  }

  Widget _planBody(BuildContext context) {
    return AsyncView<_RoadmapData>(
      load: _load,
      builder: (context, data) {
        final quarters = data.quarters.where((q) => q['year'] == _year).toList();
        final color = _yearColors[_year]!;
        final timeline = _timeline(data.batch, _year);
        final topicsTotal = quarters.fold<int>(0, (a, q) => a + (q['topics'] as List).length + _planTotal(data, q));
        final topicsDone = quarters.fold<int>(0, (a, q) => a + (q['topics'] as List).where((t) => data.done.contains('${q['_id']}:${(t as Map)['_id']}')).length + _planDone(data, q));
        final progress = topicsTotal == 0 ? 0.0 : topicsDone / topicsTotal;
        // all three years together (shown separately so it is not confused with this year's progress)
        final allTotal = data.quarters.fold<int>(0, (a, q) => a + (q['topics'] as List).length + _planTotal(data, q));
        final allDone = data.quarters.fold<int>(0, (a, q) => a + (q['topics'] as List).where((t) => data.done.contains('${q['_id']}:${(t as Map)['_id']}')).length + _planDone(data, q));
        final allPct = allTotal == 0 ? 0 : (allDone * 100 / allTotal).round();
        Map<String, dynamic>? nextQ;
        Map<String, dynamic>? nextT;
        for (final q in quarters) {
          for (final t in (q['topics'] as List).cast<Map<String, dynamic>>()) {
            if (!data.done.contains('${q['_id']}:${t['_id']}')) {
              nextQ = q;
              nextT = t;
              break;
            }
          }
          if (nextT != null) break;
        }
        return PageList(
          children: [
            const SizedBox(height: 6),
            PillTabs<int>(options: {1: tr('year', {'n': '1'}), 2: tr('year', {'n': '2'}), 3: tr('year', {'n': '3'})}, value: _year, onChanged: (y) => setState(() => _year = y)),
            if (topicsTotal > 0) ...[
              const SizedBox(height: 14),
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Row(
                    children: [
                      SizedBox(
                        width: 64,
                        height: 64,
                        child: Stack(
                          alignment: Alignment.center,
                          children: [
                            SizedBox.expand(child: CircularProgressIndicator(value: progress, strokeWidth: 7, color: kOrange, backgroundColor: kPeachStrong)),
                            Text('${(progress * 100).round()}%', style: TextStyle(fontWeight: FontWeight.w900, color: kInk)),
                          ],
                        ),
                      ),
                      const SizedBox(width: 16),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(tr('yearProgress', {'n': '$_year'}), style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: kInk)),
                            const SizedBox(height: 2),
                            Text(tr('topicsDone', {'a': '$topicsDone', 'b': '$topicsTotal'}), style: TextStyle(color: kMuted, fontSize: 13)),
                            const SizedBox(height: 8),
                            ClipRRect(borderRadius: BorderRadius.circular(6), child: LinearProgressIndicator(value: progress, minHeight: 6, color: kOrange, backgroundColor: kPeachStrong)),
                            if (timeline != null) Padding(padding: const EdgeInsets.only(top: 6), child: Text(tr('timelineElapsed', {'p': '${(timeline * 100).round()}'}), style: TextStyle(fontSize: 11.5, color: kMuted))),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
            if (allTotal > 0) ...[
              const SizedBox(height: 10),
              Card(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      const Icon(Icons.public_rounded, size: 18, color: kAccentBlue),
                      const SizedBox(width: 8),
                      Expanded(child: Text(tr('overallSyllabus'), style: TextStyle(fontWeight: FontWeight.w800, color: kInk))),
                      Text('$allPct%', style: const TextStyle(fontWeight: FontWeight.w900, color: kAccentBlue)),
                    ]),
                    const SizedBox(height: 4),
                    Text(tr('topicsDone', {'a': '$allDone', 'b': '$allTotal'}), style: TextStyle(color: kMuted, fontSize: 12.5)),
                    const SizedBox(height: 8),
                    ClipRRect(borderRadius: BorderRadius.circular(6), child: LinearProgressIndicator(value: allDone / allTotal, minHeight: 6, color: kAccentBlue, backgroundColor: const Color(0xFFE3ECFA))),
                  ]),
                ),
              ),
            ],
            if (nextT != null) ...[
              const SizedBox(height: 10),
              Card(
                color: kPeachSoft,
                child: ListTile(
                  leading: const Icon(Icons.flag_circle, color: kBrand, size: 30),
                  title: Text(tr('nextTopic'), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kMuted)),
                  subtitle: Text('${nextT['subject'] ?? ''}', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: kInk)),
                  trailing: Text('Q${nextQ!['quarterNo']}', style: const TextStyle(fontWeight: FontWeight.w900, color: kBrand)),
                ),
              ),
            ],
            SectionTitle(tr('quarters')),
            if (quarters.isEmpty) Card(child: EmptyNote(tr('roadmapEmpty'))),
            for (final q in quarters) ...[
              Card(
                clipBehavior: Clip.antiAlias,
                child: Theme(
                  data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
                  child: ExpansionTile(
                    initiallyExpanded: q == quarters.first,
                    leading: Container(
                      width: 46,
                      height: 46,
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: color.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(12)),
                      child: Text('Q${q['quarterNo']}', style: TextStyle(color: color, fontWeight: FontWeight.w900)),
                    ),
                    title: Text(loc(q['title']), style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text('${tr('topicsDone', {'a': '${(q['topics'] as List).where((t) => data.done.contains('${q['_id']}:${(t as Map)['_id']}')).length + _planDone(data, q)}', 'b': '${(q['topics'] as List).length + _planTotal(data, q)}'})} · ${tr('months')} ${q['monthFrom']}–${q['monthTo']}', style: const TextStyle(fontSize: 12.5)),
                    childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
                    expandedCrossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      ..._planWidgets(data, q, color),
                      for (final t in (q['topics'] as List).cast<Map<String, dynamic>>())
                        Container(
                          width: double.infinity,
                          margin: const EdgeInsets.only(top: 8),
                          padding: const EdgeInsets.all(12),
                          decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(10)),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Checkbox(
                                value: data.done.contains('${q['_id']}:${t['_id']}'),
                                activeColor: kOrange,
                                visualDensity: VisualDensity.compact,
                                onChanged: (_) => _toggle(data, q, t),
                              ),
                              _TopicPicture(subject: '${t['subject'] ?? ''}', color: color),
                              const SizedBox(width: 12),
                              Expanded(
                                child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('${t['subject'] ?? ''}', style: TextStyle(fontWeight: FontWeight.w700, color: kInk)),
                              if (t['sources'] != null) ...[
                                const SizedBox(height: 4),
                                Text('${t['sources']}', style: TextStyle(fontSize: 13, color: kMuted)),
                              ],
                              if (t['target'] != null) ...[
                                const SizedBox(height: 6),
                                Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                  const Icon(Icons.flag, size: 15, color: kOrange),
                                  const SizedBox(width: 6),
                                  Expanded(child: Text('${t['target']}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600))),
                                ]),
                              ],
                            ],
                          ),
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 10),
            ],
          ],
        );
      },
    );
  }
}

/// Small picture next to a topic: a default photo chosen from the subject name, or a plain book icon.
class _TopicPicture extends StatelessWidget {
  const _TopicPicture({required this.subject, required this.color});
  final String subject;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return SubjectBadge(size: 52, text: subject);
  }
}

/// One planned item inside a quarter: a syllabus topic to study / revise, or a practice test.
class _PlanRow extends StatelessWidget {
  const _PlanRow({required this.item, required this.color, required this.onToggle});
  final Map<String, dynamic> item;
  final Color color;
  final VoidCallback? onToggle;

  @override
  Widget build(BuildContext context) {
    final isTest = item['kind'] == 'test';
    final topic = item['topic'] as Map<String, dynamic>?;
    final test = item['test'] as Map<String, dynamic>?;
    final kind = item['kind'] == 'revision' ? tr('kindRevision') : isTest ? tr('kindTest') : tr('kindStudy');
    final hours = (item['studyHours'] as num?) ?? 0;
    final target = parseDate(item['targetDate']);
    final done = item['done'] == true;
    final where = [if (topic?['subject'] != null) loc(topic!['subject']), if (topic?['chapter'] != null) loc(topic!['chapter'])].join(' › ');
    final bits = [kind, if (hours > 0) tr('hoursShort', {'n': fmtNum(hours)}), if (target != null) tr('targetBy', {'d': fmtDate(target)})].join(' · ');
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(top: 6),
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 8),
      decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(10)),
      child: Row(children: [
        if (isTest)
          Padding(padding: const EdgeInsets.all(8), child: Icon(done ? Icons.check_circle : Icons.assignment_outlined, color: done ? const Color(0xFF059669) : const Color(0xFF7C3AED)))
        else
          Checkbox(value: done, activeColor: kOrange, visualDensity: VisualDensity.compact, onChanged: (_) => onToggle?.call()),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(isTest ? loc(test?['title']) : loc(topic?['name']), style: TextStyle(fontWeight: FontWeight.w700, color: kInk, decoration: done && !isTest ? TextDecoration.lineThrough : null)),
            if (where.isNotEmpty) Text(where, style: TextStyle(fontSize: 12, color: kMuted)),
            Text(bits, style: TextStyle(fontSize: 11.5, color: color, fontWeight: FontWeight.w700)),
            if ((item['note'] as String?)?.isNotEmpty ?? false) Text('${item['note']}', style: TextStyle(fontSize: 12, color: kMuted)),
          ]),
        ),
      ]),
    );
  }
}
