import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/banner_slider.dart';
import '../widgets/brand.dart';
import 'more_screen.dart';
import 'video_player_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.onOpenTab});
  final void Function(int tab) onOpenTab;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  Future<Map<String, dynamic>> _load() async {
    final res = await Future.wait([
      Api.instance.get('/student/home'),
      Api.instance.get('/student/banners').catchError((_) => <String, dynamic>{'data': <dynamic>[]}),
      Api.instance.get('/student/dashboard').catchError((_) => <String, dynamic>{'data': <String, dynamic>{}}),
    ]);
    final d = res[0]['data'] as Map<String, dynamic>;
    d['banners'] = res[1]['data'];
    d['dash'] = res[2]['data'];
    await Session.instance.updateUser(d['student'] as Map<String, dynamic>);
    Session.instance.unread.value = ((d['dash'] as Map)['unreadNotices'] as num?)?.toInt() ?? 0;
    return d;
  }

  String _greeting() {
    final h = DateTime.now().hour;
    return h < 12 ? tr('greetMorning') : (h < 17 ? tr('greetAfternoon') : tr('greetEvening'));
  }

  void _openVideo(Map<String, dynamic> m, {int start = 0}) {
    final url = resolveUrl(m['url'] as String?);
    if (url.isEmpty) return;
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => VideoPlayerScreen(id: '${m['_id']}', title: loc(m['title']), url: url, startSeconds: start))).then((_) {
      if (mounted) setState(() {});
    });
  }

  Future<void> _toggleTopic(Map<String, dynamic> t) async {
    final next = !(t['done'] == true);
    setState(() => t['done'] = next);
    try {
      await Api.instance.put(t['quarter'] == null ? '/student/syllabus/topics/${t['_id']}' : '/student/roadmap/${t['quarter']}/topics/${t['_id']}', {'done': next});
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => t['done'] = !next);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    return AsyncView<Map<String, dynamic>>(
      load: _load,
      builder: (context, d) {
        final batch = d['batch'] as Map<String, dynamic>?;
        final stats = d['stats'] as Map<String, dynamic>;
        final dash = (d['dash'] as Map).cast<String, dynamic>();
        final notices = (d['notices'] as List).cast<Map<String, dynamic>>();
        final events = (d['events'] as List).cast<Map<String, dynamic>>();
        final banners = ((d['banners'] as List?) ?? const []).cast<Map<String, dynamic>>();
        final cont = (dash['continueLearning'] as Map?)?.cast<String, dynamic>();
        final plan = (dash['plan'] as Map?)?.cast<String, dynamic>();
        final study = (dash['study'] as Map?)?.cast<String, dynamic>();
        final syllabus = (dash['syllabus'] as Map?)?.cast<String, dynamic>();
        final exam = (dash['exam'] as Map?)?.cast<String, dynamic>();
        final quote = (dash['quote'] as String?) ?? '';
        final topics = ((plan?['topics'] as List?) ?? const []).cast<Map<String, dynamic>>();
        final nextLectures = ((plan?['nextLectures'] as List?) ?? const []).cast<Map<String, dynamic>>();
        final pendingTests = (plan?['pendingTests'] as num?)?.toInt() ?? 0;
        final examDate = parseDate(exam?['date']);
        final daysLeft = examDate == null ? null : examDate.difference(DateTime.now()).inDays + 1;
        final synTotal = (syllabus?['total'] as num?)?.toInt() ?? 0;
        final synDone = (syllabus?['done'] as num?)?.toInt() ?? 0;
        final synPct = synTotal == 0 ? 0 : (synDone * 100 / synTotal).round();

        return PageList(
          children: [
            const SizedBox(height: 4),
            Row(children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(_greeting(), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w900, color: kInk)),
                  Text(fmtDate(DateTime.now()), style: const TextStyle(color: kMuted)),
                ]),
              ),
              if (daysLeft != null && daysLeft >= 0)
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                  decoration: BoxDecoration(color: const Color(0xFFFFEDD9), borderRadius: BorderRadius.circular(14)),
                  child: Column(children: [
                    Text('$daysLeft', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: kBrand, height: 1)),
                    Text(tr('daysLeft'), style: const TextStyle(fontSize: 10.5, color: kBrand, fontWeight: FontWeight.w700)),
                  ]),
                ),
            ]),
            const SizedBox(height: 12),
            BannerSlider(
              banners: banners,
              first: Container(
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(gradient: kHeaderGradient, borderRadius: BorderRadius.circular(16)),
                child: Stack(
                  children: [
                    Positioned(right: -18, bottom: -10, child: Opacity(opacity: 0.22, child: Image.asset('assets/mataji.png', height: 150))),
                    Padding(
                      padding: const EdgeInsets.all(16),
                      child: FittedBox(
                        fit: BoxFit.scaleDown,
                        alignment: Alignment.topLeft,
                        child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('GPSC Class 1–2', style: TextStyle(color: Color(0xFFFFD9B8), fontWeight: FontWeight.w700)),
                          Text(batch != null ? '${batch['name']}' : 'Arambh Batch', style: const TextStyle(color: Colors.white, fontSize: 21, fontWeight: FontWeight.w900)),
                          const SizedBox(height: 4),
                          Text(tr('heroLine'), style: const TextStyle(color: Colors.white, height: 1.35)),
                          const SizedBox(height: 12),
                          FilledButton(
                            onPressed: () => widget.onOpenTab(1),
                            style: FilledButton.styleFrom(backgroundColor: kOrange, minimumSize: const Size(0, 36), padding: const EdgeInsets.symmetric(horizontal: 18)),
                            child: Text(tr('viewRoadmap'), style: const TextStyle(fontWeight: FontWeight.w700)),
                          ),
                        ],
                      ),
                      ),
                    ),
                  ],
                ),
              ),
            ),

            // ---- Continue learning ----
            if (cont != null) ...[
              SectionTitle(tr('continueLearning')),
              _ContinueCard(item: cont, onTap: () => _openVideo((cont['material'] as Map).cast<String, dynamic>(), start: (cont['positionSeconds'] as num).toInt())),
            ],

            // ---- Today's plan ----
            SectionTitle(tr('todaysPlan')),
            Card(
              child: Padding(
                padding: const EdgeInsets.all(14),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (plan?['quarter'] != null) ...[
                    Text('Q${(plan!['quarter'] as Map)['quarterNo']} · ${loc((plan['quarter'] as Map)['title'])}', style: const TextStyle(fontWeight: FontWeight.w800, color: kBrand)),
                    const SizedBox(height: 6),
                  ],
                  if (topics.isEmpty && nextLectures.isEmpty && pendingTests == 0) Text(tr('planEmpty'), style: const TextStyle(color: kMuted)),
                  for (final t in topics.take(5))
                    CheckboxListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      controlAffinity: ListTileControlAffinity.leading,
                      activeColor: kOrange,
                      value: t['done'] == true,
                      onChanged: (_) => _toggleTopic(t),
                      title: Text('${t['subject'] ?? ''}', style: TextStyle(fontWeight: FontWeight.w600, decoration: t['done'] == true ? TextDecoration.lineThrough : null)),
                      subtitle: (t['target'] ?? '').toString().isEmpty ? null : Text('${t['target']}', style: const TextStyle(fontSize: 12.5)),
                    ),
                  if (pendingTests > 0) ...[
                    const Divider(height: 18),
                    InkWell(
                      onTap: () => widget.onOpenTab(2),
                      child: Row(children: [
                        const Icon(Icons.quiz, color: kOrange, size: 20),
                        const SizedBox(width: 10),
                        Expanded(child: Text(tr('testsWaiting', {'n': '$pendingTests'}), style: const TextStyle(fontWeight: FontWeight.w600))),
                        const Icon(Icons.chevron_right, color: kMuted),
                      ]),
                    ),
                  ],
                  if (nextLectures.isNotEmpty) ...[
                    const Divider(height: 18),
                    Text(tr('recommendedNext'), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kMuted)),
                    for (final m in nextLectures)
                      ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        leading: const Icon(Icons.play_circle_fill, color: kBrand),
                        title: Text(loc(m['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
                        subtitle: m['subject'] is Map ? Text(loc((m['subject'] as Map)['name'])) : null,
                        onTap: () => _openVideo(m),
                      ),
                  ],
                ]),
              ),
            ),

            // ---- Stats ----
            const SizedBox(height: 14),
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 1.9,
              children: [
                _Stat(icon: Icons.check_circle, color: const Color(0xFF059669), label: tr('testsTaken'), value: '${stats['testsTaken']}', onTap: () => widget.onOpenTab(2)),
                _Stat(icon: Icons.insights, color: const Color(0xFF2563EB), label: tr('avgScore'), value: '${stats['avgPercent']}%'),
                _Stat(icon: Icons.schedule, color: kOrange, label: tr('studyHours'), value: '${study?['totalHours'] ?? 0} h'),
                _Stat(icon: Icons.local_fire_department, color: const Color(0xFFDC2626), label: tr('streak'), value: tr('days', {'n': '${study?['streak'] ?? 0}'})),
              ],
            ),
            SectionTitle(tr('syllabusProgress')),
            Card(
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: () => widget.onOpenTab(1),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: synTotal == 0
                      ? Text(tr('syllabusNone'), style: const TextStyle(color: kMuted))
                      : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            Expanded(child: Text(tr('topicsDone', {'a': '$synDone', 'b': '$synTotal'}), style: const TextStyle(fontWeight: FontWeight.w700))),
                            Text('$synPct%', style: const TextStyle(color: kBrand, fontWeight: FontWeight.w800)),
                          ]),
                          const SizedBox(height: 10),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(6),
                            child: LinearProgressIndicator(value: synDone / synTotal, minHeight: 8, color: kOrange, backgroundColor: const Color(0xFFFFE4D0)),
                          ),
                        ]),
                ),
              ),
            ),

            // ---- Exam countdown ----
            if (daysLeft != null && daysLeft >= 0) ...[
              const SizedBox(height: 12),
              Card(
                color: const Color(0xFFFFF7ED),
                child: ListTile(
                  leading: const Icon(Icons.event_available, color: kBrand),
                  title: Text('${exam?['name'] ?? tr('examDate')}', style: const TextStyle(fontWeight: FontWeight.w800)),
                  subtitle: Text('${fmtDate(exam?['date'])} · ${tr('daysToGo', {'n': '$daysLeft'})}'),
                ),
              ),
            ],

            // ---- Notices & events ----
            SectionTitle(tr('latestNotices'), action: TextButton(onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NoticesPage())), child: Text(tr('viewAll')))),
            if (notices.isEmpty) Card(child: EmptyNote(tr('noNotices'))),
            for (final n in notices) ...[
              Card(
                child: ListTile(
                  leading: Icon(Icons.campaign, color: n['priority'] == 'urgent' ? Colors.red : kOrange),
                  title: Text(loc(n['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text(fmtDate(n['publishAt'])),
                ),
              ),
              const SizedBox(height: 8),
            ],
            SectionTitle(tr('upcomingEvents')),
            if (events.isEmpty) Card(child: EmptyNote(tr('noEvents'))),
            for (final e in events) ...[
              Card(
                child: ListTile(
                  leading: const Icon(Icons.event, color: Color(0xFF2563EB)),
                  title: Text(loc(e['title']), style: const TextStyle(fontWeight: FontWeight.w600)),
                  subtitle: Text([fmtDateTime(e['startAt']), if (e['speaker'] != null) e['speaker']].join('\n')),
                  isThreeLine: e['speaker'] != null,
                ),
              ),
              const SizedBox(height: 8),
            ],

            // ---- Daily motivation ----
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: const Color(0xFFFFF1E6), borderRadius: BorderRadius.circular(14)),
              child: Column(children: [
                Text(quote.isNotEmpty ? quote : 'ઉતિષ્ઠ જાગ્રત વારાન્નીબોધત', textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: kBrand, height: 1.4)),
                const SizedBox(height: 4),
                const Text('Gyan | Seva | Safalta', style: TextStyle(color: kMuted, fontSize: 12)),
              ]),
            ),
          ],
        );
      },
    );
  }
}

class _ContinueCard extends StatelessWidget {
  const _ContinueCard({required this.item, required this.onTap});
  final Map<String, dynamic> item;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final m = (item['material'] as Map).cast<String, dynamic>();
    final pos = (item['positionSeconds'] as num).toInt();
    final dur = (item['durationSeconds'] as num).toInt();
    final thumb = resolveUrl(m['thumbnail'] as String?);
    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Row(children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: SizedBox(
                width: 96,
                height: 64,
                child: thumb.isEmpty
                    ? Container(color: kBrand, child: const Icon(Icons.play_circle_fill, color: Colors.white, size: 34))
                    : Image.network(thumb, fit: BoxFit.cover, errorBuilder: (_, _, _) => Container(color: kBrand, child: const Icon(Icons.play_circle_fill, color: Colors.white, size: 34))),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(loc(m['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800, height: 1.25)),
                const SizedBox(height: 2),
                Text([if (m['subject'] is Map) loc((m['subject'] as Map)['name']), if ((m['instructor'] ?? '').toString().isNotEmpty) '${m['instructor']}'].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: kMuted, fontSize: 12.5)),
                const SizedBox(height: 8),
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(value: dur > 0 ? (pos / dur).clamp(0.0, 1.0) : 0, minHeight: 5, color: kOrange, backgroundColor: const Color(0xFFFFE4D0)),
                ),
              ]),
            ),
            const SizedBox(width: 8),
            const Icon(Icons.play_circle_fill, color: kOrange, size: 34),
          ]),
        ),
      ),
    );
  }
}

class _Stat extends StatelessWidget {
  const _Stat({required this.icon, required this.color, required this.label, required this.value, this.onTap});
  final IconData icon;
  final Color color;
  final String label;
  final String value;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) => Card(
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 12),
            child: Row(children: [
              Container(
                width: 38,
                height: 38,
                decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)),
                child: Icon(icon, color: color, size: 21),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(mainAxisAlignment: MainAxisAlignment.center, crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(value, style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: kInk)),
                  Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 11.5, color: kMuted)),
                ]),
              ),
            ]),
          ),
        ),
      );
}
