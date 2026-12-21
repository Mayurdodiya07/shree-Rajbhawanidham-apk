import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/cached_image.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/banner_slider.dart';
import 'more_screen.dart';
import 'profile_screen.dart';
import '../widgets/home_widgets.dart';
import '../widgets/ui_kit.dart';
import '../core/push_routes.dart';
import 'ai_tutor_screen.dart';
import 'assignments_screen.dart';
import 'attendance_screen.dart';
import 'current_affairs_screen.dart';
import 'downloads_screen.dart';
import 'live_screen.dart';
import 'notifications_screen.dart';
import 'notice_detail_screen.dart';
import 'reader_screen.dart';
import 'video_player_screen.dart';
import 'analytics_screen.dart';
import 'calendar_screen.dart';
import 'doubts_screen.dart';
import 'quiz_screen.dart';
import 'study_timer_screen.dart';
import 'package:intl/intl.dart';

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
      // only the counts are used (To do card); a failure here never blocks the home screen
      Api.instance.get('/student/assignments').catchError((_) => <String, dynamic>{'summary': <String, dynamic>{}}),
      // calendar card (next exam, next events, deadlines); optional like the others
      Api.instance.get('/student/calendar/upcoming').catchError((_) => <String, dynamic>{'data': <String, dynamic>{}}),
    ]);
    final d = res[0]['data'] as Map<String, dynamic>;
    d['banners'] = res[1]['data'];
    d['dash'] = res[2]['data'];
    d['asg'] = res[3]['summary'] ?? <String, dynamic>{};
    d['cal'] = res[4]['data'] ?? <String, dynamic>{};
    await Session.instance.updateUser(d['student'] as Map<String, dynamic>);
    Session.instance.unread.value = ((d['dash'] as Map)['unreadNotices'] as num?)?.toInt() ?? 0;
    return d;
  }

  String _greetKey() {
    final h = DateTime.now().hour;
    return h < 12 ? 'greetMorning' : (h < 17 ? 'greetAfternoon' : 'greetEvening');
  }

  /// Opens a page from a home shortcut (pull down on Home to refresh the counts afterwards)
  void _push(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  bool _canJoin(Map<String, dynamic> e) => '${e['link'] ?? ''}'.trim().isNotEmpty || e['type'] == 'test';

  /// Join: open the event's own link (in the app), or the Tests tab for a test; otherwise show the events list.
  void _openEvent(Map<String, dynamic> e) {
    final link = '${e['link'] ?? ''}'.trim();
    if (link.isNotEmpty) {
      final full = link.toLowerCase().startsWith('http') ? link : 'https://$link';
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReaderScreen(title: loc(e['title']), url: full)));
    } else if (e['type'] == 'test') {
      widget.onOpenTab(2);
    } else {
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => const EventsPage()));
    }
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
        final asg = ((d['asg'] as Map?) ?? const {}).cast<String, dynamic>();
        final asgPending = (asg['pending'] as num?)?.toInt() ?? 0;
        final asgReturned = (asg['returned'] as num?)?.toInt() ?? 0;
        final asgMissed = (asg['missing'] as num?)?.toInt() ?? 0;
        final examDate = parseDate(exam?['date']);
        final daysLeft = examDate == null ? null : examDate.difference(DateTime.now()).inDays + 1;
        final synTotal = (syllabus?['total'] as num?)?.toInt() ?? 0;
        final synDone = (syllabus?['done'] as num?)?.toInt() ?? 0;
        final synPct = synTotal == 0 ? 0 : (synDone * 100 / synTotal).round();

        return PageList(
          children: [
            const SizedBox(height: 2),
            WelcomeSection(greeting: tr(_greetKey()), name: Session.instance.name.trim(), daysLeft: daysLeft),
            const SizedBox(height: 10),
            BannerSlider(
              banners: banners,
              // the batch's own banner (set in the admin batch setup) replaces the default hero; tap opens "My Batch"
              first: resolveUrl(batch?['banner'] as String?).isNotEmpty
                  ? _BatchBanner(batch: batch!, onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(initialTab: 1, onOpenTab: widget.onOpenTab))))
                  : ArambhHeroBanner(batchName: batch != null ? '${batch['name']}' : tr('appName'), tag: '${batch?['examName'] ?? ''}', onRoadmap: () => widget.onOpenTab(1)),
            ),
            const SizedBox(height: 16),
            StudentStatsCard(items: [
              StatItem(Icons.check_circle_rounded, kGreen, tr('testsTaken'), '${stats['testsTaken']}', onTap: () => widget.onOpenTab(2)),
              StatItem(Icons.trending_up_rounded, kBlue, tr('avgScore'), '${stats['avgPercent']}%'),
              StatItem(Icons.schedule_rounded, kOrange, tr('studyHours'), '${study?['totalHours'] ?? 0} h'),
              StatItem(Icons.local_fire_department_rounded, kRed, tr('streak'), tr((study?['streak'] ?? 0) == 1 ? 'day1' : 'days', {'n': '${study?['streak'] ?? 0}'})),
            ]),

            // ---- To do: what is waiting for the student ----
            AppSectionHeader(title: tr('toDo'), icon: Icons.task_alt_rounded),
            Card(
              clipBehavior: Clip.antiAlias,
              child: Column(children: [
                TaskRow(icon: Icons.quiz_rounded, color: kOrange, title: tr('testsToTake'), subtitle: tr('testsToTakeSub'), count: pendingTests, onTap: () => widget.onOpenTab(2)),
                const Divider(height: 1, indent: 66),
                TaskRow(
                  icon: Icons.assignment_rounded,
                  color: kAccentPurple,
                  title: tr('asgToSubmit'),
                  subtitle: asgReturned > 0 ? tr('asgReturnedN', {'n': '$asgReturned'}) : (asgMissed > 0 ? tr('asgMissedN', {'n': '$asgMissed'}) : tr('asgToSubmitSub')),
                  count: asgPending + asgReturned,
                  onTap: () => _push(const AssignmentsScreen()),
                ),
              ]),
            ),

            // ---- Quick access ----
            AppSectionHeader(title: tr('quickAccess'), icon: Icons.apps_rounded),
            QuickActionGrid(items: [
              QuickAction(Icons.assignment_rounded, kAccentPurple, tr('assignments'), () => _push(const AssignmentsScreen()), badge: asgPending + asgReturned),
              QuickAction(Icons.event_available_rounded, kSuccess, tr('attendance'), () => _push(const AttendanceScreen())),
              QuickAction(Icons.live_tv_rounded, kError, tr('liveClasses'), () => _push(const LiveScreen())),
              QuickAction(Icons.newspaper_rounded, kAccentBlue, tr('currentAffairs'), () => _push(const CurrentAffairsScreen())),
              QuickAction(Icons.auto_awesome_rounded, kOrange, tr('aiTutor'), () => _push(const AiTutorScreen())),
              QuickAction(Icons.receipt_long_rounded, kAccentTeal, tr('myFees'), () => _push(const FeesPage())),
              QuickAction(Icons.download_for_offline_rounded, kBrand, tr('downloads'), () => _push(const DownloadsScreen())),
              QuickAction(Icons.notifications_rounded, kWarning, tr('notifications'), () => _push(const NotificationsScreen(onOpen: openPushTarget))),
              QuickAction(Icons.calendar_month_rounded, kAccentBlue, tr('calendar'), () => _push(const CalendarScreen())),
              QuickAction(Icons.local_fire_department_rounded, kOrange, tr('dailyQuiz'), () => _push(const QuizScreen())),
              QuickAction(Icons.contact_support_rounded, kAccentPurple, tr('doubts'), () => _push(const DoubtsScreen())),
              QuickAction(Icons.insights_rounded, kSuccess, tr('myPerformance'), () => _push(const AnalyticsScreen())),
              QuickAction(Icons.timer_rounded, kAccentTeal, tr('studyTimer'), () => _push(const StudyTimerScreen())),
            ]),

            // ---- Calendar: next exam, next 3 events, deadlines this week ----
            _CalendarCard(data: (d['cal'] as Map?)?.cast<String, dynamic>() ?? const {}, onOpen: () => _push(const CalendarScreen())),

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
                  if (topics.isEmpty && nextLectures.isEmpty) Text(tr('planEmpty'), style: TextStyle(color: kMuted)),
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
                  if (nextLectures.isNotEmpty) ...[
                    const Divider(height: 18),
                    Text(tr('recommendedNext'), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kMuted)),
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

            // ---- Continue learning ----
            if (cont != null) ...[
              SectionTitle(tr('continueLearning')),
              _ContinueCard(item: cont, onTap: () => _openVideo((cont['material'] as Map).cast<String, dynamic>(), start: (cont['positionSeconds'] as num).toInt())),
            ],

            // ---- Upcoming events ----
            HomeSectionHeader(icon: Icons.event_note_rounded, title: tr('upcomingEvents'), onViewAll: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const EventsPage()))),
            if (events.isEmpty) WarmCard(child: EmptyNote(tr('noEvents'))),
            for (final e in events) ...[
              UpcomingEventCard(
                title: loc(e['title']),
                when: fmtDateTime(e['startAt']),
                speaker: e['speaker'] as String?,
                actionLabel: _canJoin(e) ? tr('joinNow') : tr('eventDetails'),
                onAction: () => _openEvent(e),
              ),
              const SizedBox(height: 10),
            ],

            // ---- Latest notices ----
            HomeSectionHeader(icon: Icons.campaign_rounded, title: tr('latestNotices'), onViewAll: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NoticesPage()))),
            if (notices.isEmpty) WarmCard(child: EmptyNote(tr('noNotices'))),
            for (final n in notices) ...[
              NoticeCard(title: loc(n['title']), date: fmtDate(n['publishAt']), urgent: n['priority'] == 'urgent', onTap: () => openNotice(context, n)),
              const SizedBox(height: 10),
            ],


            const SizedBox(height: 4),
            SectionTitle(tr('syllabusProgress')),
            Card(
              child: InkWell(
                borderRadius: BorderRadius.circular(14),
                onTap: () => widget.onOpenTab(1),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: synTotal == 0
                      ? Text(tr('syllabusNone'), style: TextStyle(color: kMuted))
                      : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            Expanded(child: Text(tr('topicsDone', {'a': '$synDone', 'b': '$synTotal'}), style: const TextStyle(fontWeight: FontWeight.w700))),
                            Text('$synPct%', style: const TextStyle(color: kBrand, fontWeight: FontWeight.w800)),
                          ]),
                          const SizedBox(height: 10),
                          ClipRRect(
                            borderRadius: BorderRadius.circular(6),
                            child: LinearProgressIndicator(value: synDone / synTotal, minHeight: 8, color: kOrange, backgroundColor: kPeachStrong),
                          ),
                        ]),
                ),
              ),
            ),

            // ---- Exam countdown ----
            if (daysLeft != null && daysLeft >= 0) ...[
              const SizedBox(height: 12),
              Card(
                color: kPeachSoft,
                child: ListTile(
                  leading: const Icon(Icons.event_available, color: kBrand),
                  title: Text('${exam?['name'] ?? ''}'.trim().isEmpty ? tr('examDate') : '${exam!['name']}', style: const TextStyle(fontWeight: FontWeight.w800)),
                  subtitle: Text('${fmtDate(exam?['date'])} · ${tr(daysLeft == 1 ? 'dayToGo1' : 'daysToGo', {'n': '$daysLeft'})}'),
                ),
              ),
            ],

            // ---- Daily motivation ----
            const SizedBox(height: 14),
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(14)),
              child: Column(children: [
                Text(quote.isNotEmpty ? quote : 'ઉતિષ્ઠ જાગ્રત વારાન્નીબોધત', textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: kBrand, height: 1.4)),
                const SizedBox(height: 4),
                Text('Gyan | Seva | Safalta', style: TextStyle(color: kMuted, fontSize: 12)),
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
                    : AppImage(thumb, fit: BoxFit.cover, error: Container(color: kBrand, child: const Icon(Icons.play_circle_fill, color: Colors.white, size: 34))),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(loc(m['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w800, height: 1.25)),
                const SizedBox(height: 2),
                Text([if (m['subject'] is Map) loc((m['subject'] as Map)['name']), if ((m['instructor'] ?? '').toString().isNotEmpty) '${m['instructor']}'].join(' · '), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: kMuted, fontSize: 12.5)),
                const SizedBox(height: 8),
                ClipRRect(
                  borderRadius: BorderRadius.circular(4),
                  child: LinearProgressIndicator(value: dur > 0 ? (pos / dur).clamp(0.0, 1.0) : 0, minHeight: 5, color: kOrange, backgroundColor: kPeachStrong),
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

/// Batch cover image uploaded by the admin, with the batch name on it
class _BatchBanner extends StatelessWidget {
  const _BatchBanner({required this.batch, required this.onTap});
  final Map<String, dynamic> batch;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    const shadow = [Shadow(blurRadius: 6, color: Colors.black54)];
    return GestureDetector(
      onTap: onTap,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(22),
        child: Stack(fit: StackFit.expand, children: [
          AppImage(resolveUrl(batch['banner'] as String?), fit: BoxFit.cover, error: const ColoredBox(color: kOrange)),
          const DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Colors.transparent, Color(0x99000000)]))),
          Positioned(
            left: 16,
            right: 16,
            bottom: 14,
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
              Text('${batch['name']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w900, shadows: shadow)),
              Row(children: [
                Flexible(child: Text('${batch['examName'] ?? ''}'.trim().isEmpty ? tr('myBatch') : '${batch['examName']}', maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, shadows: shadow))),
                const Icon(Icons.chevron_right_rounded, color: Colors.white),
              ]),
            ]),
          ),
        ]),
      ),
    );
  }
}


/// Home: next exam, the next three calendar items and this week's deadlines (from /student/calendar/upcoming).
class _CalendarCard extends StatelessWidget {
  const _CalendarCard({required this.data, required this.onOpen});
  final Map<String, dynamic> data;
  final VoidCallback onOpen;

  Widget _row(Map<String, dynamic> it) {
    final when = parseDate(it['startAt']);
    final kind = it['kind'] as String?;
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 5),
      child: Row(children: [
        Container(
          width: 44,
          padding: const EdgeInsets.symmetric(vertical: 4),
          decoration: BoxDecoration(color: calColor(kind).withValues(alpha: 0.12), borderRadius: BorderRadius.circular(10)),
          child: Column(children: [
            Text(when == null ? '' : DateFormat('d').format(when), style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: calColor(kind))),
            Text(when == null ? '' : DateFormat('MMM').format(when), style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w700, color: calColor(kind))),
          ]),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(loc(it['title']), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w700, color: kInk)),
            Text('${tr('cal_kind_$kind')} · ${it['allDay'] == true || when == null ? tr('allDay') : DateFormat('E, h:mm a').format(when)}', style: TextStyle(fontSize: 12, color: kMuted)),
          ]),
        ),
      ]),
    );
  }

  @override
  Widget build(BuildContext context) {
    final exam = (data['nextExam'] as Map?)?.cast<String, dynamic>();
    final events = ((data['events'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final deadlines = ((data['deadlines'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final examAt = parseDate(exam?['startAt']);
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      AppSectionHeader(title: tr('calendar'), icon: Icons.calendar_month_rounded, actionLabel: tr('viewAll'), onAction: onOpen),
      Card(
        child: InkWell(
          borderRadius: BorderRadius.circular(kRadius),
          onTap: onOpen,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              if (exam != null && examAt != null)
                Container(
                  margin: const EdgeInsets.only(bottom: 10),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(color: kTintRed, borderRadius: BorderRadius.circular(kRadiusSmall)),
                  child: Row(children: [
                    const Icon(Icons.workspace_premium_rounded, color: kError),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(tr('nextExam'), style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: kError)),
                        Text(loc(exam['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w800, color: kInk)),
                        Text(fmtDateTime(exam['startAt']), style: TextStyle(fontSize: 12, color: kMuted)),
                      ]),
                    ),
                    LiveCountdown(target: examAt, builder: (_, left) => StatusPill(shortDuration(left), color: kError)),
                  ]),
                ),
              if (events.isEmpty && deadlines.isEmpty && exam == null) Text(tr('calendarEmpty'), style: TextStyle(color: kMuted)),
              for (final e in events) _row(e),
              if (deadlines.isNotEmpty) ...[
                const Divider(height: 18),
                Text(tr('deadlinesThisWeek'), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kMuted)),
                for (final e in deadlines) _row(e),
              ],
            ]),
          ),
        ),
      ),
    ]);
  }
}
