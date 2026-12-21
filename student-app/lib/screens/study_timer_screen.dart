import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/outbox.dart';
import '../core/reminders.dart';
import '../core/study_timer.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import '../widgets/ui_kit.dart';
import 'calendar_screen.dart';

String clock(int s) {
  final h = s ~/ 3600;
  final m = (s % 3600) ~/ 60;
  final ss = s % 60;
  return h > 0 ? '$h:${m.toString().padLeft(2, '0')}:${ss.toString().padLeft(2, '0')}' : '${m.toString().padLeft(2, '0')}:${ss.toString().padLeft(2, '0')}';
}

String hoursMin(num seconds) {
  final m = (seconds / 60).round();
  return m >= 60 ? '${m ~/ 60}h ${m % 60}m' : '${m}m';
}

/// Study timer, Pomodoro, study report + daily target, and the revision reminder list.
class StudyTimerScreen extends StatefulWidget {
  const StudyTimerScreen({super.key, this.initialTab = 0});
  final int initialTab;

  @override
  State<StudyTimerScreen> createState() => _StudyTimerScreenState();
}

class _StudyTimerScreenState extends State<StudyTimerScreen> {
  late int _tab = widget.initialTab;
  int _reload = 0;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('studyTimer')),
        body: Column(children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(kGap, 12, kGap, 0),
            child: PillTabs<int>(options: {0: tr('timerTab'), 1: tr('reportTab'), 2: tr('revisionsTab')}, value: _tab, onChanged: (v) => setState(() => _tab = v)),
          ),
          Expanded(child: switch (_tab) { 1 => _Report(key: ValueKey('r$_reload')), 2 => const _Revisions(), _ => _TimerPane(onSaved: () => setState(() => _reload++)) }),
        ]),
      );
}

class _TimerPane extends StatefulWidget {
  const _TimerPane({required this.onSaved});
  final VoidCallback onSaved;

  @override
  State<_TimerPane> createState() => _TimerPaneState();
}

class _TimerPaneState extends State<_TimerPane> {
  final t = StudyTimer.instance;
  late final _label = TextEditingController(text: t.label);
  List<Map<String, dynamic>> _subjects = [];

  @override
  void initState() {
    super.initState();
    // subject of the session (feeds subject-wise study time); the list is cached for offline use
    Api.instance.get('/student/subjects').then((r) {
      if (mounted) setState(() => _subjects = (r['data'] as List).cast<Map<String, dynamic>>());
    }).catchError((_) {});
  }

  @override
  void dispose() {
    _label.dispose();
    super.dispose();
  }

  Future<void> _stop() async {
    final secs = await t.stop();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(secs >= 60 ? tr('sessionSaved', {'t': hoursMin(secs)}) : tr('sessionTooShort'))));
    widget.onSaved();
  }

  Future<void> _settings() async {
    var s = t.studyMin, sh = t.shortMin, l = t.longMin, c = t.cyclesBeforeLong;
    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, set) {
          Widget row(String label, int v, int min, int max, ValueChanged<int> on) => ListTile(
                title: Text(label),
                trailing: Row(mainAxisSize: MainAxisSize.min, children: [
                  IconButton(onPressed: v > min ? () => set(() => on(v - (max > 20 ? 5 : 1))) : null, icon: const Icon(Icons.remove_circle_outline)),
                  SizedBox(width: 44, child: Text('$v', textAlign: TextAlign.center, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
                  IconButton(onPressed: v < max ? () => set(() => on(v + (max > 20 ? 5 : 1))) : null, icon: const Icon(Icons.add_circle_outline)),
                ]),
              );
          return SafeArea(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              row(tr('pomoStudyMin'), s, 5, 120, (v) => s = v.clamp(5, 120)),
              row(tr('pomoShortMin'), sh, 1, 30, (v) => sh = v.clamp(1, 30)),
              row(tr('pomoLongMin'), l, 5, 60, (v) => l = v.clamp(5, 60)),
              row(tr('pomoCycles'), c, 2, 8, (v) => c = v.clamp(2, 8)),
              Padding(padding: const EdgeInsets.all(16), child: FilledButton(onPressed: () {
                t.configure(study: s, short: sh, long: l, cycles: c);
                Navigator.pop(ctx);
              }, child: Text(tr('save')))),
            ]),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: t,
        builder: (context, _) {
          final pomo = t.mode == 'pomodoro';
          final shown = pomo ? t.remaining : t.elapsed;
          final progress = pomo ? 1 - t.remaining / t.phaseLength : (t.elapsed % 3600) / 3600;
          final phaseColor = !pomo ? kOrange : t.pomoPhase == 'study' ? kOrange : kSuccess;
          return ListView(padding: const EdgeInsets.all(kGap), children: [
            Row(children: [
              Expanded(
                child: SegmentedButton<String>(
                  showSelectedIcon: false,
                  segments: [ButtonSegment(value: 'timer', label: Text(tr('stopwatch')), icon: const Icon(Icons.timer_outlined)), ButtonSegment(value: 'pomodoro', label: Text(tr('pomodoro')), icon: const Icon(Icons.av_timer_rounded))],
                  selected: {t.mode},
                  onSelectionChanged: t.active ? null : (v) => t.setMode(v.first),
                ),
              ),
              if (pomo) IconButton(tooltip: tr('settings'), onPressed: t.active ? null : _settings, icon: const Icon(Icons.tune_rounded)),
            ]),
            const SizedBox(height: 24),
            Center(
              child: SizedBox(
                width: 240,
                height: 240,
                child: Stack(fit: StackFit.expand, children: [
                  CircularProgressIndicator(value: progress.clamp(0.0, 1.0).toDouble(), strokeWidth: 12, color: phaseColor, backgroundColor: kPeachSoft, strokeCap: StrokeCap.round),
                  Center(
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      if (pomo) Text(tr('pomo_${t.pomoPhase}'), style: TextStyle(color: phaseColor, fontWeight: FontWeight.w800)),
                      Text(clock(shown), style: TextStyle(fontSize: 46, fontWeight: FontWeight.w800, color: kInk, fontFeatures: const [FontFeature.tabularFigures()])),
                      if (pomo) Text(tr('cyclesDone', {'n': '${t.completedCycles}'}), style: TextStyle(color: kMuted, fontSize: 12)),
                      if (!pomo && t.running) Text(tr('studying'), style: TextStyle(color: kMuted)),
                    ]),
                  ),
                ]),
              ),
            ),
            const SizedBox(height: 24),
            TextField(
              controller: _label,
              enabled: !t.active,
              onChanged: (v) => t.setLabel(v, t.subjectId),
              decoration: InputDecoration(labelText: tr('whatStudying'), prefixIcon: const Icon(Icons.edit_outlined), isDense: true),
            ),
            if (_subjects.isNotEmpty) ...[
              const SizedBox(height: 10),
              DropdownButtonFormField<String?>(
                initialValue: _subjects.any((x) => x['_id'] == t.subjectId) ? t.subjectId : null,
                isExpanded: true,
                decoration: InputDecoration(labelText: tr('subjectOptional'), prefixIcon: const Icon(Icons.menu_book_outlined), isDense: true),
                items: [
                  DropdownMenuItem<String?>(value: null, child: Text(tr('noSubject'))),
                  for (final x in _subjects) DropdownMenuItem<String?>(value: x['_id'] as String, child: Text(loc(x['name']), overflow: TextOverflow.ellipsis)),
                ],
                onChanged: t.active ? null : (v) => t.setLabel(_label.text, v),
              ),
            ],
            const SizedBox(height: 16),
            Row(children: [
              if (t.active) ...[
                Expanded(child: OutlinedButton.icon(onPressed: _stop, icon: const Icon(Icons.stop_rounded), label: Text(tr('stopSave')))),
                const SizedBox(width: 10),
              ],
              Expanded(
                child: FilledButton.icon(
                  onPressed: t.running ? t.pause : t.start,
                  icon: Icon(t.running ? Icons.pause_rounded : Icons.play_arrow_rounded),
                  label: Text(t.running ? tr('pause') : (t.active ? tr('resume') : tr('start'))),
                ),
              ),
            ]),
            if (pomo && t.pomoPhase != 'study') TextButton(onPressed: t.skipPhase, child: Text(tr('skipBreak'))),
            const SizedBox(height: 12),
            ListenableBuilder(
              listenable: Outbox.instance,
              builder: (context, _) {
                final n = Outbox.instance.itemsOf('study').length;
                return n == 0 ? const SizedBox.shrink() : StatusPill(tr('sessionsWaiting', {'n': '$n'}), color: kWarning, icon: Icons.cloud_upload_outlined);
              },
            ),
            Text(pomo ? tr('pomoHint') : tr('timerHint'), style: TextStyle(color: kMuted, fontSize: 12.5)),
          ]);
        },
      );
}

class _Report extends StatefulWidget {
  const _Report({super.key});

  @override
  State<_Report> createState() => _ReportState();
}

class _ReportState extends State<_Report> {
  int _reload = 0;

  Future<void> _target(int current) async {
    var v = current == 0 ? 120 : current;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, set) => AlertDialog(
          title: Text(tr('dailyTarget')),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            Text(hoursMin(v * 60), style: const TextStyle(fontSize: 28, fontWeight: FontWeight.w800)),
            Slider(value: v.toDouble(), min: 30, max: 720, divisions: 23, label: hoursMin(v * 60), onChanged: (x) => set(() => v = x.round())),
          ]),
          actions: [TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('cancel'))), FilledButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('save')))],
        ),
      ),
    );
    if (ok != true) return;
    try {
      await Api.instance.put('/student/prefs', {'dailyStudyTargetMinutes': v});
      if (mounted) setState(() => _reload++);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) => AsyncView<Map<String, dynamic>>(
        key: ValueKey(_reload),
        load: () async => (await Api.instance.get('/student/study/sessions', query: {'days': 30}))['data'] as Map<String, dynamic>,
        builder: (context, d) {
          final last7 = (d['last7'] as List).cast<Map<String, dynamic>>();
          final target = (d['targetMinutes'] as num?)?.toInt() ?? 0;
          final today = (d['today'] as num).toInt();
          final maxS = [...last7.map((x) => (x['seconds'] as num).toInt()), target * 60, 3600].reduce((a, b) => a > b ? a : b);
          final sessions = (d['sessions'] as List).cast<Map<String, dynamic>>();
          return PageList(children: [
            Row(children: [
              Expanded(child: _Box(label: tr('today'), value: hoursMin(today), icon: Icons.today_rounded, color: kOrange)),
              const SizedBox(width: 10),
              Expanded(child: _Box(label: tr('thisWeek'), value: hoursMin(d['week'] as num), icon: Icons.date_range_rounded, color: kAccentBlue)),
              const SizedBox(width: 10),
              Expanded(child: _Box(label: tr('streak'), value: tr('daysN', {'n': '${d['streak']}'}), icon: Icons.local_fire_department_rounded, color: kError)),
            ]),
            const SizedBox(height: 12),
            Card(
              child: ListTile(
                leading: const IconBadge(Icons.flag_rounded, color: kSuccess),
                title: Text(target == 0 ? tr('setDailyTarget') : tr('dailyTargetN', {'t': hoursMin(target * 60)})),
                subtitle: target == 0 ? Text(tr('dailyTargetHint')) : LinearProgressIndicator(value: (today / (target * 60)).clamp(0.0, 1.0).toDouble(), minHeight: 6, color: kSuccess),
                trailing: const Icon(Icons.edit_outlined),
                onTap: () => _target(target),
              ),
            ),
            AppSectionHeader(title: tr('last7Days'), icon: Icons.bar_chart_rounded),
            Container(
              height: 190,
              padding: const EdgeInsets.fromLTRB(10, 14, 10, 8),
              decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(kRadius), border: Border.all(color: kBorder)),
              child: Row(crossAxisAlignment: CrossAxisAlignment.end, children: [
                for (final x in last7)
                  Expanded(
                    child: Column(mainAxisAlignment: MainAxisAlignment.end, children: [
                      Text((x['seconds'] as num) > 0 ? hoursMin(x['seconds'] as num) : '', style: TextStyle(fontSize: 9.5, color: kMuted)),
                      const SizedBox(height: 3),
                      Container(
                        height: 120 * ((x['seconds'] as num) / maxS).toDouble() + 2,
                        margin: const EdgeInsets.symmetric(horizontal: 6),
                        decoration: BoxDecoration(color: target > 0 && (x['seconds'] as num) >= target * 60 ? kSuccess : kOrange, borderRadius: BorderRadius.circular(6)),
                      ),
                      const SizedBox(height: 6),
                      Text(DateFormat('E').format(DateTime.parse('${x['day']}')), style: TextStyle(fontSize: 11, color: kMuted)),
                    ]),
                  ),
              ]),
            ),
            AppSectionHeader(title: tr('sessionHistory'), icon: Icons.history_rounded),
            if (sessions.isEmpty) EmptyNote(tr('noSessions')),
            for (final s in sessions.take(30))
              Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  leading: IconBadge(s['mode'] == 'pomodoro' ? Icons.av_timer_rounded : Icons.timer_outlined, color: kOrange),
                  title: Text((s['label'] as String?)?.isNotEmpty == true ? '${s['label']}' : (s['subject'] != null ? loc((s['subject'] as Map)['name']) : tr(s['mode'] == 'pomodoro' ? 'pomodoro' : 'stopwatch'))),
                  subtitle: Text(fmtDateTime(s['startedAt'])),
                  trailing: Text(hoursMin(s['seconds'] as num), style: TextStyle(fontWeight: FontWeight.w800, color: kInk)),
                ),
              ),
          ]);
        },
      );
}

class _Box extends StatelessWidget {
  const _Box({required this.label, required this.value, required this.icon, required this.color});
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
          FittedBox(child: Text(value, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: kInk))),
          Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.5, color: kMuted)),
        ]),
      );
}

/// Revision reminders (personal calendar entries of kind "revision"): pending + completed.
class _Revisions extends StatefulWidget {
  const _Revisions();

  @override
  State<_Revisions> createState() => _RevisionsState();
}

class _RevisionsState extends State<_Revisions> {
  int _reload = 0;
  bool _done = false;

  Future<void> _add() async {
    final ok = await showModalBottomSheet<bool>(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => PersonalEventEditor(day: DateTime.now().add(const Duration(days: 1)), presetKind: 'revision'));
    if (ok == true && mounted) {
      setState(() => _reload++);
      Reminders.refresh();
    }
  }

  Future<void> _toggle(Map<String, dynamic> r) async {
    try {
      await Outbox.instance.send('calendar', 'PUT', '/student/calendar/personal/${r['_id']}', {'done': r['done'] != true});
      if (mounted) setState(() => _reload++);
      Reminders.refresh();
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) => Stack(children: [
        AsyncView<Map<String, dynamic>>(
          key: ValueKey('$_reload$_done'),
          load: () => Api.instance.get('/student/calendar/personal', query: {'kind': 'revision', 'status': _done ? 'done' : 'pending'}),
          builder: (context, res) {
            final list = (res['data'] as List).cast<Map<String, dynamic>>();
            final now = DateTime.now();
            return PageList(children: [
              Row(children: [
                ChoiceChip(label: Text(tr('pending')), selected: !_done, onSelected: (_) => setState(() => _done = false)),
                const SizedBox(width: 8),
                ChoiceChip(label: Text(tr('completed')), selected: _done, onSelected: (_) => setState(() => _done = true)),
              ]),
              const SizedBox(height: 8),
              if (list.isEmpty) EmptyState(icon: Icons.replay_circle_filled_outlined, title: _done ? tr('noRevisionsDone') : tr('noRevisions'), message: _done ? null : tr('revisionsHint'), actionLabel: _done ? null : tr('addRevision'), onAction: _done ? null : _add),
              for (final r in list)
                Builder(builder: (_) {
                  final when = parseDate(r['startAt']);
                  final overdue = !_done && when != null && when.isBefore(now);
                  return Card(
                    margin: const EdgeInsets.only(bottom: 8),
                    child: ListTile(
                      leading: IconButton(onPressed: () => _toggle(r), icon: Icon(r['done'] == true ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded, color: r['done'] == true ? kSuccess : kMuted)),
                      title: Text('${r['title']}', style: TextStyle(decoration: r['done'] == true ? TextDecoration.lineThrough : null)),
                      subtitle: Text('${overdue ? '${tr('overdue')} · ' : ''}${fmtDateTime(r['startAt'])}${r['remindMinutes'] != null ? ' · 🔔' : ''}', style: TextStyle(color: overdue ? kError : kMuted)),
                    ),
                  );
                }),
              const SizedBox(height: 80),
            ]);
          },
        ),
        Positioned(right: kGap, bottom: kGap, child: FloatingActionButton.extended(heroTag: 'rev', onPressed: _add, backgroundColor: kBrand, foregroundColor: Colors.white, icon: const Icon(Icons.add_alarm_rounded), label: Text(tr('addRevision')))),
      ]);
}
