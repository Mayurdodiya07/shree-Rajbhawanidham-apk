import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/profile_photo.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/avatar.dart';
import '../widgets/brand.dart';
import '../widgets/linkified_text.dart';
import 'notice_detail_screen.dart';
import '../widgets/server_dialog.dart';
import 'ai_tutor_screen.dart';
import 'profile_screen.dart';
import 'fees_screen.dart';
import 'free_ai_screen.dart';
import 'study_screen.dart';
import '../widgets/ui_kit.dart';
import 'assignments_screen.dart';
import 'attendance_screen.dart';
import 'notifications_screen.dart';
import '../core/push_routes.dart';
import 'analytics_screen.dart';
import 'calculator_screen.dart';
import 'calendar_screen.dart';
import 'doubts_screen.dart';
import 'notes_screen.dart';
import 'quiz_screen.dart';
import 'search_screen.dart';
import 'settings_screen.dart';
import 'study_timer_screen.dart';

const _kVersion = '1.0.0';

class MoreScreen extends StatelessWidget {
  const MoreScreen({super.key, this.onOpenTab});

  /// lets "My Batch" shortcuts jump to the Roadmap / Tests / Study tabs
  final void Function(int tab)? onOpenTab;

  void _push(BuildContext context, String title, Widget body) =>
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => _Page(title: title, body: body)));

  Future<void> _run(BuildContext context, Future<String?> Function() job) async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      final msg = await job();
      if (msg != null) messenger.showSnackBar(SnackBar(content: Text(msg)));
    } on ApiException catch (e) {
      messenger.showSnackBar(SnackBar(content: Text(e.message)));
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(tr('photoFailed'))));
    }
  }

  void _photoSheet(BuildContext context) {
    final hasPhoto = ((Session.instance.user?['avatar'] as String?) ?? '').isNotEmpty;
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Align(alignment: Alignment.centerLeft, child: Text(tr('profilePhoto'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800))),
            ),
            ListTile(
              leading: const Icon(Icons.photo_camera, color: kOrange),
              title: Text(tr('takePhoto')),
              onTap: () {
                Navigator.pop(ctx);
                _run(context, () => changeProfilePhoto(ImageSource.camera));
              },
            ),
            ListTile(
              leading: const Icon(Icons.photo_library, color: kOrange),
              title: Text(tr('chooseGallery')),
              onTap: () {
                Navigator.pop(ctx);
                _run(context, () => changeProfilePhoto(ImageSource.gallery));
              },
            ),
            if (hasPhoto)
              ListTile(
                leading: const Icon(Icons.delete_outline, color: Colors.red),
                title: Text(tr('removePhoto'), style: const TextStyle(color: Colors.red)),
                onTap: () {
                  Navigator.pop(ctx);
                  _run(context, removeProfilePhoto);
                },
              ),
          ],
        ),
      ),
    );
  }

  void _go(BuildContext context, Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  void _pickLanguage(BuildContext context) {
    final s = Session.instance;
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 4),
              child: Align(alignment: Alignment.centerLeft, child: Text(tr('language'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800))),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Align(alignment: Alignment.centerLeft, child: Text(tr('languageHint'), style: TextStyle(color: kMuted, fontSize: 12.5))),
            ),
            for (final l in const [('en', 'English'), ('gu', 'ગુજરાતી'), ('hi', 'हिन्दी')])
              ListTile(
                title: Text(l.$2, style: const TextStyle(fontWeight: FontWeight.w600)),
                trailing: s.lang == l.$1 ? const Icon(Icons.check_circle, color: kOrange) : null,
                onTap: () {
                  s.setLang(l.$1);
                  Navigator.pop(ctx);
                },
              ),
          ],
        ),
      ),
    );
  }

  /// Share of profile details that are filled in (photo, e-mail, phone, address, guardian contact, college).
  int _completion(Map<String, dynamic>? u) {
    if (u == null) return 0;
    final fields = ['avatar', 'email', 'phone', 'address', 'guardianPhone', 'college', 'dob'];
    final done = fields.where((f) => (u[f] ?? '').toString().isNotEmpty).length;
    return (done * 100 / fields.length).round();
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) {
        final pct = _completion(s.user);
        return PageList(
          children: [
            const SizedBox(height: 6),
            Card(
              child: ListTile(
                contentPadding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                // the card opens My Profile (details, edit, batch, fees); the photo itself opens the photo menu
                onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(onOpenTab: onOpenTab))),
                trailing: Icon(Icons.chevron_right_rounded, color: kMuted),
                leading: GestureDetector(
                  onTap: () => _photoSheet(context),
                  child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    const StudentAvatar(radius: 28),
                    Positioned(
                      right: -4,
                      bottom: -4,
                      child: Container(
                        padding: const EdgeInsets.all(4),
                        decoration: BoxDecoration(color: kOrange, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)),
                        child: const Icon(Icons.camera_alt, size: 12, color: Colors.white),
                      ),
                    ),
                  ],
                ),
                ),
                title: Text(s.name, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 17)),
                subtitle: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text([s.user?['rollNo'], s.user?['phone'] ?? s.user?['email']].where((e) => e != null).join('\n')),
                  const SizedBox(height: 6),
                  Row(children: [
                    Expanded(child: ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: pct / 100, minHeight: 5, color: kOrange, backgroundColor: kPeachStrong))),
                    const SizedBox(width: 8),
                    Text(tr('profileComplete', {'p': '$pct'}), style: TextStyle(fontSize: 11.5, color: kMuted)),
                  ]),
                ]),
              ),
            ),
            // ---- grouped menu (design system: MenuGroup / MenuRow) ----
            MenuGroup(title: tr('grpAccount'), children: [
              MenuRow(icon: Icons.person_rounded, color: kOrange, label: tr('myProfile'), subtitle: tr('profileComplete', {'p': '$pct'}), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(onOpenTab: onOpenTab)))),
              MenuRow(icon: Icons.groups_rounded, color: kAccentBlue, label: tr('myBatch'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ProfileScreen(initialTab: 1, onOpenTab: onOpenTab)))),
              MenuRow(icon: Icons.receipt_long_rounded, color: kAccentTeal, label: tr('myFees'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const FeesPage()))),
            ]),
            MenuGroup(title: tr('grpLearning'), children: [
              MenuRow(icon: Icons.insights_rounded, color: kAccentPurple, label: tr('myPerformance'), subtitle: tr('myPerformanceSub'), onTap: () => _go(context, const AnalyticsScreen())),
              MenuRow(icon: Icons.local_fire_department_rounded, color: kOrange, label: tr('dailyQuiz'), subtitle: tr('dailyQuizSubShort'), onTap: () => _go(context, const QuizScreen())),
              MenuRow(icon: Icons.calendar_month_rounded, color: kAccentBlue, label: tr('calendar'), subtitle: tr('calendarSub'), onTap: () => _go(context, const CalendarScreen())),
              MenuRow(icon: Icons.timer_rounded, color: kAccentTeal, label: tr('studyTimer'), subtitle: tr('studyTimerSub'), onTap: () => _go(context, const StudyTimerScreen())),
              MenuRow(icon: Icons.replay_circle_filled_rounded, color: const Color(0xFFC2410C), label: tr('revisionReminders'), onTap: () => _go(context, const StudyTimerScreen(initialTab: 2))),
              MenuRow(icon: Icons.sticky_note_2_rounded, color: kAccentTeal, label: tr('myNotes'), onTap: () => _go(context, const NotesScreen())),
              MenuRow(icon: Icons.calculate_rounded, color: kAccentBlue, label: tr('calculator'), onTap: () => _go(context, const CalculatorScreen())),
              MenuRow(icon: Icons.auto_awesome_rounded, color: kBrand, label: tr('aiTutor'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const AiTutorScreen()))),
              MenuRow(icon: Icons.forum_rounded, color: kSuccess, label: tr('freeAi'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const FreeAiScreen()))),
              MenuRow(icon: Icons.assignment_rounded, color: kAccentPurple, label: tr('assignments'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const AssignmentsScreen()))),
              MenuRow(icon: Icons.event_available_rounded, color: kSuccess, label: tr('attendance'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const AttendanceScreen()))),
              MenuRow(icon: Icons.event_rounded, color: kAccentBlue, label: tr('events'), onTap: () => _push(context, tr('events'), const _Events())),
              MenuRow(icon: Icons.flag_rounded, color: kSuccess, label: tr('goalChecklist'), onTap: () => _push(context, tr('goalChecklist'), const _Milestones())),
              MenuRow(icon: Icons.bookmark_rounded, color: kAccentPurple, label: tr('savedItems'), onTap: () => _push(context, tr('savedItems'), const _Saved())),
              MenuRow(icon: Icons.history_rounded, color: kAccentTeal, label: tr('studyHistory'), onTap: () => _push(context, tr('studyHistory'), const _History())),
              MenuRow(icon: Icons.emoji_events_rounded, color: kWarning, label: tr('achievements'), onTap: () => _push(context, tr('achievements'), const _Achievements())),
            ]),
            MenuGroup(title: tr('grpCommunication'), children: [
              MenuRow(icon: Icons.contact_support_rounded, color: kAccentPurple, label: tr('doubts'), subtitle: tr('doubtsSub'), onTap: () => _go(context, const DoubtsScreen())),
              MenuRow(icon: Icons.notifications_active_rounded, color: kError, label: tr('notifications'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NotificationsScreen(onOpen: openPushTarget)))),
              MenuRow(icon: Icons.campaign_rounded, color: kOrange, label: tr('announcements'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NoticesPage()))),
            ]),
            MenuGroup(title: tr('grpPreferences'), children: [
              MenuRow(icon: Icons.tune_rounded, color: kOrange, label: tr('settings'), subtitle: tr('settingsSub'), onTap: () => _go(context, const SettingsScreen())),
              MenuRow(icon: Icons.search_rounded, color: kAccentBlue, label: tr('search'), onTap: () => _go(context, const SearchScreen())),
              MenuRow(icon: Icons.translate_rounded, color: kAccentPurple, label: tr('language'), trailing: const {'en': 'English', 'gu': 'ગુજરાતી', 'hi': 'हिन्दी'}[s.lang], onTap: () => _pickLanguage(context)),
              MenuRow(icon: Icons.support_agent_rounded, color: kAccentBlue, label: tr('helpSupport'), onTap: () => _push(context, tr('helpSupport'), const _Help())),
            ]),
            MenuGroup(title: tr('grpInformation'), children: [
              MenuRow(icon: Icons.privacy_tip_rounded, color: kMuted, label: tr('privacyPolicy'), onTap: () => _push(context, tr('privacyPolicy'), const _TextPage('privacy'))),
              MenuRow(icon: Icons.gavel_rounded, color: kMuted, label: tr('terms'), onTap: () => _push(context, tr('terms'), const _TextPage('terms'))),
              // the server address lives inside About (and on the login screen), not in the student menu
              MenuRow(icon: Icons.info_outline_rounded, color: kMuted, label: tr('aboutApp'), trailing: _kVersion, onTap: () => _push(context, tr('aboutApp'), const _About())),
            ]),
            const SizedBox(height: 18),
            const SizedBox(height: 6),
            Container(
              height: 110,
              clipBehavior: Clip.antiAlias,
              decoration: BoxDecoration(gradient: kHeaderGradient, borderRadius: BorderRadius.circular(16)),
              child: Stack(
                children: [
                  Positioned(right: -10, bottom: -20, child: Opacity(opacity: 0.25, child: Image.asset('assets/mataji.png', height: 140))),
                  const Padding(
                    padding: EdgeInsets.all(20),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: Text('Gyan | Seva | Safalta', style: TextStyle(color: Colors.white, fontSize: 21, fontWeight: FontWeight.w900, height: 1.2)),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48), foregroundColor: Colors.red, side: const BorderSide(color: Color(0xFFFCA5A5))),
              icon: const Icon(Icons.logout),
              label: Text(tr('signOut')),
              onPressed: () async {
                final ok = await showDialog<bool>(
                  context: context,
                  builder: (ctx) => AlertDialog(
                    title: Text(tr('signOutQ')),
                    actions: [
                      TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('cancel'))),
                      TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('signOut'), style: const TextStyle(color: Colors.red))),
                    ],
                  ),
                );
                if (ok == true) await s.logout();
              },
            ),
          ],
        );
      },
    );
  }
}

class _Page extends StatelessWidget {
  const _Page({required this.title, required this.body});
  final String title;
  final Widget body;

  @override
  Widget build(BuildContext context) => Scaffold(appBar: BrandAppBar(title: title), body: body);
}

/// "My fees" as its own page (used from More and from the Home fee summary).
class FeesPage extends StatelessWidget {
  const FeesPage({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(appBar: BrandAppBar(title: tr('myFees')), body: const FeesBody());
}

class NoticesPage extends StatelessWidget {
  const NoticesPage({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(appBar: BrandAppBar(title: tr('notices')), body: const _Notices());
}

class _Notices extends StatelessWidget {
  const _Notices();

  @override
  Widget build(BuildContext context) => AsyncView<List<Map<String, dynamic>>>(
        load: () async => ((await Api.instance.get('/student/notices', query: {'limit': 50}))['data'] as List).cast<Map<String, dynamic>>(),
        builder: (context, items) => items.isEmpty
            ? PageList(children: [const SizedBox(height: 60), EmptyNote(tr('noNotices'))])
            : PageList(children: [
                for (final n in items) ...[
                  Card(
                    clipBehavior: Clip.antiAlias,
                    child: InkWell(
                      onTap: () => openNotice(context, n),
                      child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Row(children: [
                          if (n['priority'] != 'normal')
                            Container(
                              margin: const EdgeInsets.only(right: 8),
                              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                              decoration: BoxDecoration(color: n['priority'] == 'urgent' ? kTintRed : kTintAmber, borderRadius: BorderRadius.circular(10)),
                              child: Text(tr('priority_${n['priority']}').toUpperCase(), style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: n['priority'] == 'urgent' ? Colors.red : const Color(0xFFB45309))),
                            ),
                          Text(fmtDate(n['publishAt']), style: TextStyle(color: kMuted, fontSize: 12.5)),
                        ]),
                        const SizedBox(height: 6),
                        Text(loc(n['title']), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                        if (loc(n['body']).isNotEmpty) ...[
                          const SizedBox(height: 6),
                          LinkifiedText(loc(n['body']), style: TextStyle(height: 1.45, color: kInk), readerTitle: loc(n['title'])),
                        ],
                        const SizedBox(height: 8),
                        Row(children: [
                          Icon(noticeTargets.contains('${n['target']}') ? Icons.arrow_forward_rounded : Icons.open_in_full_rounded, size: 15, color: kOrange),
                          const SizedBox(width: 4),
                          Text(noticeTargets.contains('${n['target']}') ? tr('openTargetN', {'p': noticeTargetName('${n['target']}')}) : tr('readFullNotice'), style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, color: kOrange)),
                        ]),
                      ]),
                    ),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
              ]),
      );
}

/// "Events" as its own page (used from More and from a notice that points to it).
class EventsPage extends StatelessWidget {
  const EventsPage({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(appBar: BrandAppBar(title: tr('events')), body: const _Events());
}

class _Events extends StatefulWidget {
  const _Events();

  @override
  State<_Events> createState() => _EventsState();
}

class _EventsState extends State<_Events> {
  bool _past = false;

  @override
  Widget build(BuildContext context) => Column(children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
          child: SegmentedButton<bool>(
            showSelectedIcon: false,
            segments: [ButtonSegment(value: false, label: Text(tr('upcoming'))), ButtonSegment(value: true, label: Text(tr('past')))],
            selected: {_past},
            onSelectionChanged: (v) => setState(() => _past = v.first),
          ),
        ),
        Expanded(
          child: AsyncView<List<Map<String, dynamic>>>(
            key: ValueKey(_past),
            load: () async => ((await Api.instance.get('/student/events', query: {'limit': 50, if (_past) 'past': 1}))['data'] as List).cast<Map<String, dynamic>>(),
            builder: (context, items) => items.isEmpty
                ? PageList(children: [const SizedBox(height: 60), EmptyNote(_past ? tr('noPastEvents') : tr('noEvents'))])
                : PageList(children: [
                    const SizedBox(height: 8),
                    for (final e in items) ...[
                      Card(
                        child: ListTile(
                          leading: const Icon(Icons.event, color: Color(0xFF2563EB)),
                          title: Text(loc(e['title']), style: const TextStyle(fontWeight: FontWeight.w700)),
                          subtitle: Text([fmtDateTime(e['startAt']), if (e['speaker'] != null) '${e['speaker']}', if (e['venue'] != null) '${e['venue']}'].join('\n')),
                          isThreeLine: true,
                        ),
                      ),
                      const SizedBox(height: 8),
                    ],
                  ]),
          ),
        ),
      ]);
}

class _Milestones extends StatelessWidget {
  const _Milestones();

  @override
  Widget build(BuildContext context) => AsyncView<List<Map<String, dynamic>>>(
        load: () async => ((await Api.instance.get('/student/milestones'))['data'] as List).cast<Map<String, dynamic>>(),
        builder: (context, items) {
          Widget group(String title, String key) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                SectionTitle(title),
                for (final m in items.where((x) => x['group'] == key)) ...[
                  Card(
                    child: ListTile(
                      leading: Icon(m['done'] == true ? Icons.check_circle : Icons.radio_button_unchecked, color: m['done'] == true ? const Color(0xFF059669) : kLine),
                      title: Text(loc(m['title']), style: const TextStyle(fontWeight: FontWeight.w600)),
                      subtitle: Text(loc(m['detail']) + (m['done'] == true ? '\n${tr('doneOn', {'d': fmtDate(m['doneAt'])})}' : '')),
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
              ]);
          return PageList(children: [
            Text(tr('mentorTicks'), style: TextStyle(color: kMuted)),
            group(tr('milestones3y'), 'milestone'),
            group(tr('day1Plan'), 'day1'),
          ]);
        },
      );
}

/// Bookmarked study material and lectures.
class _Saved extends StatefulWidget {
  const _Saved();

  @override
  State<_Saved> createState() => _SavedState();
}

class _SavedState extends State<_Saved> {
  int _reload = 0;

  @override
  Widget build(BuildContext context) => AsyncView<List<Map<String, dynamic>>>(
        key: ValueKey(_reload),
        load: () async => ((await Api.instance.get('/student/bookmarks'))['data'] as List).cast<Map<String, dynamic>>(),
        builder: (context, items) => items.isEmpty
            ? PageList(children: [const SizedBox(height: 60), EmptyNote(tr('nothingSaved'))])
            : PageList(children: [
                for (final m in items) ...[
                  Card(
                    child: ListTile(
                      leading: Icon(m['type'] == 'video' ? Icons.play_circle_fill : Icons.description, color: kBrand),
                      title: Text(loc(m['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)),
                      subtitle: Text([typeName(m['type'] as String?), if (m['subject'] is Map) loc((m['subject'] as Map)['name'])].join(' · ')),
                      trailing: IconButton(
                        icon: const Icon(Icons.bookmark, color: kOrange),
                        tooltip: tr('removeSaved'),
                        onPressed: () async {
                          await Api.instance.delete('/student/bookmarks/${m['_id']}');
                          if (mounted) setState(() => _reload++);
                        },
                      ),
                      onTap: () => openMaterial(context, m),
                    ),
                  ),
                  const SizedBox(height: 8),
                ],
              ]),
      );
}

/// Recently opened lectures and documents, with how far the student got.
class _History extends StatelessWidget {
  const _History();

  @override
  Widget build(BuildContext context) => AsyncView<List<Map<String, dynamic>>>(
        load: () async => ((await Api.instance.get('/student/history'))['data'] as List).cast<Map<String, dynamic>>(),
        builder: (context, rows) => rows.isEmpty
            ? PageList(children: [const SizedBox(height: 60), EmptyNote(tr('nothingRecent'))])
            : PageList(children: [
                for (final r in rows) ...[
                  Builder(builder: (context) {
                    final m = (r['material'] as Map).cast<String, dynamic>();
                    final pos = (r['positionSeconds'] as num).toInt();
                    final dur = (r['durationSeconds'] as num).toInt();
                    return Card(
                      child: ListTile(
                        leading: Icon(r['completed'] == true ? Icons.check_circle : (m['type'] == 'video' ? Icons.play_circle_fill : Icons.description), color: r['completed'] == true ? const Color(0xFF059669) : kBrand),
                        title: Text(loc(m['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)),
                        subtitle: Text([fmtDateTime(r['lastWatchedAt']), if (dur > 0) '${(pos * 100 / dur).clamp(0, 100).round()}%'].join(' · ')),
                        onTap: () => openMaterial(context, m, startSeconds: pos),
                      ),
                    );
                  }),
                  const SizedBox(height: 8),
                ],
              ]),
      );
}

/// Badges earned from real activity (tests, study time, streak, syllabus), never hardcoded.
class _Achievements extends StatelessWidget {
  const _Achievements();

  @override
  Widget build(BuildContext context) => AsyncView<Map<String, dynamic>>(
        load: () async {
          final r = await Future.wait([Api.instance.get('/student/home'), Api.instance.get('/student/dashboard')]);
          return {'home': r[0]['data'], 'dash': r[1]['data']};
        },
        builder: (context, d) {
          final stats = ((d['home'] as Map)['stats'] as Map).cast<String, dynamic>();
          final dash = (d['dash'] as Map).cast<String, dynamic>();
          final study = (dash['study'] as Map).cast<String, dynamic>();
          final syl = (dash['syllabus'] as Map).cast<String, dynamic>();
          final tests = (stats['testsTaken'] as num).toInt();
          final hours = (study['totalHours'] as num).toDouble();
          final streak = (study['streak'] as num).toInt();
          final synTotal = (syl['total'] as num).toInt();
          final synPct = synTotal == 0 ? 0 : ((syl['done'] as num) * 100 / synTotal).round();
          final list = <(IconData, String, String, bool)>[
            (Icons.quiz, tr('ach_firstTest'), tr('ach_firstTestD'), tests >= 1),
            (Icons.workspace_premium, tr('ach_tests10'), tr('ach_tests10D'), tests >= 10),
            (Icons.local_fire_department, tr('ach_streak7'), tr('ach_streak7D'), streak >= 7),
            (Icons.schedule, tr('ach_hours10'), tr('ach_hours10D'), hours >= 10),
            (Icons.auto_stories, tr('ach_hours50'), tr('ach_hours50D'), hours >= 50),
            (Icons.route, tr('ach_syl25'), tr('ach_syl25D'), synPct >= 25),
            (Icons.flag_circle, tr('ach_syl50'), tr('ach_syl50D'), synPct >= 50),
          ];
          return PageList(children: [
            for (final a in list) ...[
              Card(
                child: ListTile(
                  leading: Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(color: a.$4 ? kTintAmber : kTintSlate, borderRadius: BorderRadius.circular(12)),
                    child: Icon(a.$1, color: a.$4 ? const Color(0xFFCA8A04) : kLine),
                  ),
                  title: Text(a.$2, style: TextStyle(fontWeight: FontWeight.w700, color: a.$4 ? kInk : kMuted)),
                  subtitle: Text(a.$3),
                  trailing: a.$4 ? const Icon(Icons.check_circle, color: Color(0xFF059669)) : Icon(Icons.lock_outline, color: kLine),
                ),
              ),
              const SizedBox(height: 8),
            ],
          ]);
        },
      );
}

class _Help extends StatelessWidget {
  const _Help();

  Future<void> _launch(String url) => launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);

  @override
  Widget build(BuildContext context) => AsyncView<Map<String, dynamic>>(
        load: () async => (await Api.instance.get('/student/app-info'))['data'] as Map<String, dynamic>,
        builder: (context, d) {
          String v(String k) => (d[k] ?? '').toString().trim();
          final digits = v('supportWhatsapp').replaceAll(RegExp(r'\D'), '');
          final tiles = <Widget>[
            if (v('supportPhone').isNotEmpty) _contact(Icons.call, tr('callUs'), v('supportPhone'), () => _launch('tel:${v('supportPhone')}')),
            if (digits.isNotEmpty) _contact(Icons.chat, 'WhatsApp', v('supportWhatsapp'), () => _launch('https://wa.me/${digits.length == 10 ? '91$digits' : digits}')),
            if (v('supportEmail').isNotEmpty) _contact(Icons.mail_outline, tr('emailUs'), v('supportEmail'), () => _launch('mailto:${v('supportEmail')}')),
          ];
          return PageList(children: [
            if (tiles.isEmpty) EmptyNote(tr('supportNone')) else ...tiles,
            if (v('supportHours').isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('${tr('supportHours')}: ${v('supportHours')}', style: TextStyle(color: kMuted))),
          ]);
        },
      );

  Widget _contact(IconData icon, String title, String value, VoidCallback onTap) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Card(
          child: ListTile(leading: Icon(icon, color: kOrange), title: Text(title, style: const TextStyle(fontWeight: FontWeight.w700)), subtitle: Text(value), trailing: Icon(Icons.chevron_right, color: kMuted), onTap: onTap),
        ),
      );
}

/// Privacy policy / terms text written by the admin.
class _TextPage extends StatelessWidget {
  const _TextPage(this.field);
  final String field;

  @override
  Widget build(BuildContext context) => AsyncView<Map<String, dynamic>>(
        load: () async => (await Api.instance.get('/student/app-info'))['data'] as Map<String, dynamic>,
        builder: (context, d) {
          final text = (d[field] ?? '').toString().trim();
          return PageList(children: [text.isEmpty ? EmptyNote(tr('notPublished')) : SelectableText(text, style: const TextStyle(height: 1.55, fontSize: 14.5))]);
        },
      );
}

class _About extends StatelessWidget {
  const _About();

  @override
  Widget build(BuildContext context) => PageList(children: [
        const SizedBox(height: 20),
        Center(child: Image.asset('assets/logo.png', width: 96, height: 96)),
        const SizedBox(height: 12),
        Center(child: Text(tr('appName'), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900))),
        const SizedBox(height: 6),
        const Center(child: Text('Gyan | Seva | Safalta', style: TextStyle(color: kBrand, fontWeight: FontWeight.w700))),
        const SizedBox(height: 18),
        Card(
          child: Column(children: [
            ListTile(title: Text(tr('version')), trailing: const Text(_kVersion)),
            const Divider(height: 1),
            StatefulBuilder(
              builder: (ctx, setState) => ListTile(
                title: Text(tr('serverAddress')),
                trailing: Text(ServerConfig.url.replaceFirst('http://', ''), style: TextStyle(color: kMuted)),
                onTap: () async {
                  await showServerDialog(ctx);
                  setState(() {});
                },
              ),
            ),
          ]),
        ),
      ]);
}

/// Opens one of the More-tab pages from elsewhere (the side menu).
void openMoreItem(BuildContext context, String key) {
  void page(String title, Widget body) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => _Page(title: title, body: body)));
  switch (key) {
    case 'history':
      page(tr('studyHistory'), const _History());
    case 'saved':
      page(tr('savedItems'), const _Saved());
    case 'achievements':
      page(tr('achievements'), const _Achievements());
    case 'goals':
      page(tr('goalChecklist'), const _Milestones());
    case 'help':
      page(tr('helpSupport'), const _Help());
    case 'language':
      const MoreScreen()._pickLanguage(context);
  }
}
