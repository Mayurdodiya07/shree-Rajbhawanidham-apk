import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/outbox.dart';
import '../core/prefs.dart';
import '../core/reminders.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';
import '../widgets/ui_kit.dart';
import 'assignments_screen.dart';
import 'live_screen.dart';
import 'notice_detail_screen.dart' show openNotice;
import 'study_screen.dart' show openMaterial;

/// Colour + icon of each calendar kind (shared with the home card)
Color calColor(String? kind) => switch (kind) {
      'exam' => kError,
      'test' => kOrange,
      'assignment' => kAccentPurple,
      'holiday' => kSuccess,
      'lecture' || 'live' => kAccentBlue,
      'study' => kAccentTeal,
      'revision' => const Color(0xFFC2410C),
      'important' => kWarning,
      'announcement' => const Color(0xFFDB2777),
      'material' => const Color(0xFF0E7490),
      _ => kMuted,
    };
IconData calIcon(String? kind) => switch (kind) {
      'exam' => Icons.workspace_premium_rounded,
      'test' => Icons.quiz_rounded,
      'assignment' => Icons.assignment_rounded,
      'holiday' => Icons.beach_access_rounded,
      'lecture' => Icons.co_present_rounded,
      'live' => Icons.live_tv_rounded,
      'study' => Icons.menu_book_rounded,
      'revision' => Icons.replay_rounded,
      'important' => Icons.priority_high_rounded,
      'personal' => Icons.person_rounded,
      'announcement' => Icons.campaign_rounded,
      'material' => Icons.description_rounded,
      _ => Icons.event_rounded,
    };

DateTime _day(DateTime d) => DateTime(d.year, d.month, d.day);

/// Academic calendar + personal planner: month / week / day views of exams, tests, assignment deadlines, holidays,
/// lectures, live classes and the student's own study blocks and revision reminders.
class CalendarScreen extends StatefulWidget {
  const CalendarScreen({super.key});

  @override
  State<CalendarScreen> createState() => _CalendarScreenState();
}

class _CalendarScreenState extends State<CalendarScreen> {
  String _view = 'month';
  DateTime _selected = _day(DateTime.now());
  late DateTime _month = DateTime(_selected.year, _selected.month);
  List<Map<String, dynamic>> _items = [];
  bool _loading = true;
  bool _offline = false;
  String? _error;
  DateTime? _loadedFrom;
  DateTime? _loadedTo;

  @override
  void initState() {
    super.initState();
    _load();
  }

  DateTime get _gridStart {
    final first = DateTime(_month.year, _month.month);
    return first.subtract(Duration(days: first.weekday - 1)); // Monday
  }

  Future<void> _load({bool force = false}) async {
    final from = _view == 'month' ? _gridStart : _day(_selected).subtract(Duration(days: _selected.weekday - 1 + 7));
    final to = _view == 'month' ? _gridStart.add(const Duration(days: 42)) : from.add(const Duration(days: 28));
    if (!force && _loadedFrom != null && !from.isBefore(_loadedFrom!) && !to.isAfter(_loadedTo!)) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final res = await Api.instance.get('/student/calendar', query: {'from': from.toUtc().toIso8601String(), 'to': to.toUtc().toIso8601String()});
      if (!mounted) return;
      setState(() {
        _items = (res['data'] as List).cast<Map<String, dynamic>>();
        _offline = res['_offline'] == true;
        _loadedFrom = from;
        _loadedTo = to;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _loading = false;
        });
      }
    }
  }

  List<Map<String, dynamic>> _on(DateTime d) => _items.where((x) {
        final s = parseDate(x['startAt']);
        return s != null && _day(s) == d;
      }).toList();

  void _moveMonth(int delta) {
    setState(() => _month = DateTime(_month.year, _month.month + delta));
    _load();
  }

  void _moveDays(int delta) {
    setState(() {
      _selected = _selected.add(Duration(days: delta));
      _month = DateTime(_selected.year, _selected.month);
    });
    _load();
  }

  Future<void> _edit([Map<String, dynamic>? item]) async {
    final saved = await showModalBottomSheet<bool>(context: context, isScrollControlled: true, showDragHandle: true, builder: (_) => PersonalEventEditor(item: item, day: _selected));
    if (saved == true) {
      await _load(force: true);
      Reminders.refresh();
    }
  }

  Future<void> _toggleDone(Map<String, dynamic> it) async {
    try {
      await Outbox.instance.send('calendar', 'PUT', '/student/calendar/personal/${it['refId']}', {'done': it['done'] != true});
      await _load(force: true);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  void _openItem(Map<String, dynamic> it) {
    if (it['editable'] == true) {
      _edit(it);
      return;
    }
    final meta = (it['meta'] as Map?)?.cast<String, dynamic>() ?? {};
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              IconBadge(calIcon(it['kind'] as String?), color: calColor(it['kind'] as String?)),
              const SizedBox(width: 12),
              Expanded(child: Text(loc(it['title']), style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: kInk))),
            ]),
            const SizedBox(height: 12),
            StatusPill(tr('cal_kind_${it['kind']}'), color: calColor(it['kind'] as String?)),
            const SizedBox(height: 10),
            _line(Icons.schedule_rounded, it['allDay'] == true ? '${fmtDate(it['startAt'])} · ${tr('allDay')}' : '${it['closesOnly'] == true ? '${tr('closesAt')} ' : ''}${fmtDateTime(it['startAt'])}${it['endAt'] != null ? ' – ${DateFormat('h:mm a').format(parseDate(it['endAt'])!)}' : ''}'),
            if ((meta['venue'] as String?)?.isNotEmpty == true) _line(Icons.place_outlined, '${meta['venue']}'),
            if ((meta['speaker'] as String?)?.isNotEmpty == true) _line(Icons.person_outline, '${meta['speaker']}'),
            if ((meta['instructor'] as String?)?.isNotEmpty == true) _line(Icons.person_outline, '${meta['instructor']}'),
            if (meta['subject'] != null) _line(Icons.menu_book_rounded, loc(meta['subject'])),
            if (meta['notice'] is Map && loc((meta['notice'] as Map)['body']).trim().isNotEmpty)
              Padding(padding: const EdgeInsets.only(top: 8), child: Text(loc((meta['notice'] as Map)['body']), maxLines: 6, overflow: TextOverflow.ellipsis, style: TextStyle(color: kInk))),
            if ((meta['description'] as String?)?.isNotEmpty == true) Padding(padding: const EdgeInsets.only(top: 8), child: Text('${meta['description']}', style: TextStyle(color: kInk))),
            const SizedBox(height: 16),
            for (final a in _actions(it, meta))
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: SizedBox(
                  width: double.infinity,
                  child: a.primary
                      ? FilledButton.icon(onPressed: () => _run(ctx, a), icon: Icon(a.icon, size: 18), label: Text(a.label))
                      : OutlinedButton.icon(onPressed: () => _run(ctx, a), icon: Icon(a.icon, size: 18), label: Text(a.label)),
                ),
              ),
          ]),
        ),
      ),
    );
  }

  void _run(BuildContext sheet, _CalAction a) {
    Navigator.pop(sheet);
    a.go();
  }

  void _push(Widget page) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => page));

  /// The pages a calendar item can send the student to: the lecture / file itself, the notice's page, the test list...
  List<_CalAction> _actions(Map<String, dynamic> it, Map<String, dynamic> meta) {
    final out = <_CalAction>[];
    final material = (meta['material'] as Map?)?.cast<String, dynamic>();
    final recording = (meta['recording'] as Map?)?.cast<String, dynamic>();
    void lecture(Map<String, dynamic> m, String label) =>
        out.add(_CalAction(m['type'] == 'video' ? Icons.play_circle_fill_rounded : Icons.description_rounded, label, () => openMaterial(context, m)));
    switch (it['source']) {
      case 'test':
        out.add(_CalAction(Icons.quiz_rounded, tr('open'), () {
          Navigator.of(context).popUntil((r) => r.isFirst);
          Session.instance.tabRequest.value = 2;
        }));
      case 'assignment':
        out.add(_CalAction(Icons.assignment_rounded, tr('open'), () => _push(AssignmentsScreen(openId: '${it['refId']}'))));
      case 'live':
        if (recording != null) lecture(recording, tr('cal_watchRecording'));
        out.add(_CalAction(Icons.live_tv_rounded, tr('cal_openLive'), () => _push(const LiveScreen())));
      case 'notice':
        final n = (meta['notice'] as Map?)?.cast<String, dynamic>();
        if (n != null) out.add(_CalAction(Icons.campaign_rounded, tr('open'), () => openNotice(context, n)));
      case 'material':
        if (material != null) lecture(material, material['type'] == 'video' ? tr('cal_watchLecture') : tr('open'));
      case 'event':
        if (material != null) lecture(material, material['type'] == 'video' ? tr('cal_watchLecture') : tr('cal_openLecture'));
        if (meta['liveClass'] != null) out.add(_CalAction(Icons.live_tv_rounded, tr('cal_openLive'), () => _push(const LiveScreen())));
        final link = '${meta['link'] ?? ''}'.trim();
        if (link.startsWith('http')) {
          out.add(_CalAction(Icons.open_in_new_rounded, tr('cal_openLink'), () async {
            final ok = await launchUrl(Uri.parse(link), mode: LaunchMode.externalApplication);
            if (!ok && mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('cannotOpenFile'))));
          }));
        }
    }
    for (var i = 0; i < out.length; i++) {
      out[i].primary = i == 0;
    }
    return out;
  }

  Widget _line(IconData i, String t) => Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [Icon(i, size: 17, color: kMuted), const SizedBox(width: 8), Expanded(child: Text(t, style: TextStyle(color: kInk)))]),
      );

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('calendar'), actions: [
          IconButton(tooltip: tr('today'), onPressed: () {
            setState(() {
              _selected = _day(DateTime.now());
              _month = DateTime(_selected.year, _selected.month);
            });
            _load();
          }, icon: const Icon(Icons.today_rounded)),
        ]),
        floatingActionButton: FloatingActionButton.extended(onPressed: () => _edit(), backgroundColor: kBrand, foregroundColor: Colors.white, icon: const Icon(Icons.add_rounded), label: Text(tr('addPlan'))),
        body: RefreshIndicator(
          onRefresh: () => _load(force: true),
          child: ListView(padding: const EdgeInsets.fromLTRB(kGap, 12, kGap, 96), children: [
            PillTabs<String>(
              options: {'month': tr('cal_month'), 'week': tr('cal_week'), 'day': tr('cal_day')},
              value: _view,
              onChanged: (v) {
                setState(() => _view = v);
                _load();
              },
            ),
            if (_offline) Padding(padding: const EdgeInsets.only(top: 10), child: StatusPill(tr('offlineCopy'), color: kWarning, icon: Icons.cloud_off_rounded)),
            if (_error != null && _items.isEmpty) Padding(padding: const EdgeInsets.only(top: 24), child: EmptyState(icon: Icons.cloud_off_rounded, title: _error!, actionLabel: tr('tryAgain'), onAction: () => _load(force: true))),
            if (_loading && _items.isEmpty) const Padding(padding: EdgeInsets.only(top: 12), child: SizedBox(height: 300, child: SkeletonList(items: 3))),
            if (_error == null || _items.isNotEmpty) ...switch (_view) { 'week' => _weekView(), 'day' => _dayView(), _ => _monthView() },
            const SizedBox(height: 12),
            _legend(),
          ]),
        ),
      );

  List<Widget> _monthView() {
    final today = _day(DateTime.now());
    final dayItems = _on(_selected);
    return [
      const SizedBox(height: 12),
      Container(
        padding: const EdgeInsets.fromLTRB(8, 4, 8, 10),
        decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(kRadius), border: Border.all(color: kBorder)),
        child: Column(children: [
          Row(children: [
            IconButton(onPressed: () => _moveMonth(-1), icon: const Icon(Icons.chevron_left_rounded)),
            Expanded(child: Text(DateFormat('MMMM y').format(_month), textAlign: TextAlign.center, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: kInk))),
            if (_loading) const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
            IconButton(onPressed: () => _moveMonth(1), icon: const Icon(Icons.chevron_right_rounded)),
          ]),
          Row(children: [for (final w in ['M', 'T', 'W', 'T', 'F', 'S', 'S']) Expanded(child: Center(child: Text(w, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: kMuted))))]),
          const SizedBox(height: 4),
          for (var r = 0; r < 6; r++)
            Row(children: [
              for (var c = 0; c < 7; c++)
                Builder(builder: (_) {
                  final d = _gridStart.add(Duration(days: r * 7 + c));
                  final inMonth = d.month == _month.month;
                  final items = _on(d);
                  final sel = d == _selected;
                  final isToday = d == today;
                  final holiday = items.any((x) => x['kind'] == 'holiday');
                  return Expanded(
                    child: InkWell(
                      borderRadius: BorderRadius.circular(10),
                      onTap: () => setState(() => _selected = d),
                      child: Container(
                        height: 46,
                        margin: const EdgeInsets.all(1.5),
                        decoration: BoxDecoration(
                          color: sel ? kOrange : (isToday ? kPeachSoft : (holiday ? kTintGreen : null)),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
                          Text('${d.day}', style: TextStyle(fontWeight: isToday || sel ? FontWeight.w800 : FontWeight.w600, color: sel ? Colors.white : (inMonth ? kInk : kMuted.withValues(alpha: 0.5)))),
                          const SizedBox(height: 3),
                          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                            for (final it in items.take(3)) Container(width: 5, height: 5, margin: const EdgeInsets.symmetric(horizontal: 1), decoration: BoxDecoration(color: sel ? Colors.white : calColor(it['kind'] as String?), shape: BoxShape.circle)),
                          ]),
                        ]),
                      ),
                    ),
                  );
                }),
            ]),
        ]),
      ),
      AppSectionHeader(title: DateFormat('EEEE, d MMMM').format(_selected), icon: Icons.event_note_rounded),
      if (dayItems.isEmpty) EmptyState(icon: Icons.event_available_rounded, title: tr('nothingThisDay'), actionLabel: tr('addPlan'), onAction: () => _edit()),
      for (final it in dayItems) _ItemTile(it: it, onTap: () => _openItem(it), onDone: it['editable'] == true ? () => _toggleDone(it) : null),
    ];
  }

  List<Widget> _weekView() {
    final start = _selected.subtract(Duration(days: _selected.weekday - 1));
    return [
      const SizedBox(height: 12),
      Row(children: [
        IconButton(onPressed: () => _moveDays(-7), icon: const Icon(Icons.chevron_left_rounded)),
        Expanded(child: Text('${DateFormat('d MMM').format(start)} – ${DateFormat('d MMM y').format(start.add(const Duration(days: 6)))}', textAlign: TextAlign.center, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: kInk))),
        IconButton(onPressed: () => _moveDays(7), icon: const Icon(Icons.chevron_right_rounded)),
      ]),
      for (var i = 0; i < 7; i++)
        Builder(builder: (_) {
          final d = start.add(Duration(days: i));
          final items = _on(d);
          final isToday = d == _day(DateTime.now());
          return Container(
            margin: const EdgeInsets.only(top: 8),
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(kRadiusSmall), border: Border.all(color: isToday ? kOrange : kBorder)),
            child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
              SizedBox(
                width: 46,
                child: Column(children: [
                  Text(DateFormat('EEE').format(d), style: TextStyle(fontSize: 12, color: kMuted, fontWeight: FontWeight.w700)),
                  Text('${d.day}', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w800, color: isToday ? kOrange : kInk)),
                ]),
              ),
              Expanded(
                child: items.isEmpty
                    ? Padding(padding: const EdgeInsets.only(top: 10), child: Text('—', style: TextStyle(color: kMuted)))
                    : Column(children: [for (final it in items) _ItemTile(it: it, compact: true, onTap: () => _openItem(it), onDone: it['editable'] == true ? () => _toggleDone(it) : null)]),
              ),
            ]),
          );
        }),
    ];
  }

  List<Widget> _dayView() {
    final items = _on(_selected);
    final allDay = items.where((x) => x['allDay'] == true).toList();
    final timed = items.where((x) => x['allDay'] != true).toList();
    return [
      const SizedBox(height: 12),
      Row(children: [
        IconButton(onPressed: () => _moveDays(-1), icon: const Icon(Icons.chevron_left_rounded)),
        Expanded(child: Text(DateFormat('EEEE, d MMMM y').format(_selected), textAlign: TextAlign.center, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800, color: kInk))),
        IconButton(onPressed: () => _moveDays(1), icon: const Icon(Icons.chevron_right_rounded)),
      ]),
      if (items.isEmpty) EmptyState(icon: Icons.event_available_rounded, title: tr('nothingThisDay'), actionLabel: tr('addPlan'), onAction: () => _edit()),
      if (allDay.isNotEmpty) ...[AppSectionHeader(title: tr('allDay'), icon: Icons.wb_sunny_outlined, padding: const EdgeInsets.fromLTRB(2, 12, 0, 6)), for (final it in allDay) _ItemTile(it: it, onTap: () => _openItem(it), onDone: it['editable'] == true ? () => _toggleDone(it) : null)],
      for (final it in timed)
        Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
          SizedBox(width: 62, child: Padding(padding: const EdgeInsets.only(top: 22), child: Text(DateFormat('h:mm a').format(parseDate(it['startAt'])!), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: kMuted)))),
          Expanded(child: _ItemTile(it: it, onTap: () => _openItem(it), onDone: it['editable'] == true ? () => _toggleDone(it) : null)),
        ]),
    ];
  }

  Widget _legend() => Wrap(spacing: 12, runSpacing: 6, children: [
        for (final k in ['exam', 'test', 'assignment', 'holiday', 'lecture', 'live', 'announcement', 'material', 'study', 'revision'])
          Row(mainAxisSize: MainAxisSize.min, children: [Container(width: 9, height: 9, decoration: BoxDecoration(color: calColor(k), shape: BoxShape.circle)), const SizedBox(width: 4), Text(tr('cal_kind_$k'), style: TextStyle(fontSize: 11.5, color: kMuted))]),
      ]);
}

class _ItemTile extends StatelessWidget {
  const _ItemTile({required this.it, required this.onTap, this.onDone, this.compact = false});
  final Map<String, dynamic> it;
  final VoidCallback onTap;
  final VoidCallback? onDone;
  final bool compact;

  @override
  Widget build(BuildContext context) {
    final kind = it['kind'] as String?;
    final c = calColor(kind);
    final done = it['done'] == true;
    final start = parseDate(it['startAt']);
    final time = it['allDay'] == true || start == null ? tr('allDay') : DateFormat('h:mm a').format(start);
    return Padding(
      padding: EdgeInsets.only(top: compact ? 4 : 8),
      child: Material(
        color: compact ? Colors.transparent : kSurface,
        borderRadius: BorderRadius.circular(kRadiusSmall),
        child: InkWell(
          borderRadius: BorderRadius.circular(kRadiusSmall),
          onTap: onTap,
          child: Container(
            padding: EdgeInsets.symmetric(horizontal: compact ? 6 : 12, vertical: compact ? 6 : 10),
            decoration: compact ? null : BoxDecoration(borderRadius: BorderRadius.circular(kRadiusSmall), border: Border.all(color: kBorder)), // rounded corners need one border colour; the icon carries the kind colour
            child: Row(children: [
              if (compact) Container(width: 4, height: 30, margin: const EdgeInsets.only(right: 8), decoration: BoxDecoration(color: c, borderRadius: BorderRadius.circular(2))) else Icon(calIcon(kind), color: c, size: 22),
              if (!compact) const SizedBox(width: 10),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(loc(it['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w700, color: kInk, decoration: done ? TextDecoration.lineThrough : null)),
                  const SizedBox(height: 2),
                  Text('${tr('cal_kind_$kind')} · ${it['closesOnly'] == true ? '${tr('closesAt')} ' : ''}$time${it['remindMinutes'] != null ? ' · 🔔' : ''}', style: TextStyle(fontSize: 12, color: kMuted)),
                ]),
              ),
              if (onDone != null) IconButton(visualDensity: VisualDensity.compact, onPressed: onDone, icon: Icon(done ? Icons.check_circle_rounded : Icons.radio_button_unchecked_rounded, color: done ? kSuccess : kMuted)),
            ]),
          ),
        ),
      ),
    );
  }
}

/// Create / edit a personal study block, revision reminder or personal event.
class PersonalEventEditor extends StatefulWidget {
  const PersonalEventEditor({super.key, this.item, required this.day, this.presetKind, this.presetTitle});
  final Map<String, dynamic>? item;
  final DateTime day;
  final String? presetKind;
  final String? presetTitle;

  @override
  State<PersonalEventEditor> createState() => _PersonalEventEditorState();
}

class _PersonalEventEditorState extends State<PersonalEventEditor> {
  late final _title = TextEditingController(text: widget.item != null ? loc(widget.item!['title']) : (widget.presetTitle ?? ''));
  late final _note = TextEditingController(text: '${((widget.item?['meta'] as Map?)?['note']) ?? ''}');
  late String _kind = (widget.item?['kind'] as String?) ?? widget.presetKind ?? 'study';
  late DateTime _start = parseDate(widget.item?['startAt']) ?? DateTime(widget.day.year, widget.day.month, widget.day.day, 18);
  late DateTime? _end = parseDate(widget.item?['endAt']);
  late bool _allDay = widget.item?['allDay'] == true;
  late int? _remind = widget.item == null ? 30 : (widget.item!['remindMinutes'] as num?)?.toInt();
  bool _busy = false;

  @override
  void dispose() {
    _title.dispose();
    _note.dispose();
    super.dispose();
  }

  Future<void> _pickDate() async {
    final d = await showDatePicker(context: context, initialDate: _start, firstDate: DateTime.now().subtract(const Duration(days: 365)), lastDate: DateTime.now().add(const Duration(days: 730)));
    if (d == null) return;
    setState(() {
      final len = _end?.difference(_start);
      _start = DateTime(d.year, d.month, d.day, _start.hour, _start.minute);
      if (len != null) _end = _start.add(len);
    });
  }

  Future<void> _pickTime(bool end) async {
    final base = end ? (_end ?? _start.add(const Duration(hours: 1))) : _start;
    final t = await showTimePicker(context: context, initialTime: TimeOfDay.fromDateTime(base));
    if (t == null) return;
    setState(() {
      final v = DateTime(_start.year, _start.month, _start.day, t.hour, t.minute);
      if (end) {
        _end = v;
      } else {
        final len = _end?.difference(_start);
        _start = v;
        if (len != null) _end = _start.add(len);
      }
    });
  }

  Future<void> _save() async {
    if (_title.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('titleRequired'))));
      return;
    }
    if (_end != null && !_allDay && _end!.isBefore(_start)) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('endAfterStart'))));
      return;
    }
    setState(() => _busy = true);
    final start = _allDay ? DateTime(_start.year, _start.month, _start.day, 8) : _start;
    final body = {
      'title': _title.text.trim(),
      'note': _note.text.trim(),
      'kind': _kind,
      'startAt': start.toUtc().toIso8601String(),
      'endAt': _allDay || _end == null ? null : _end!.toUtc().toIso8601String(),
      'allDay': _allDay,
      'remindMinutes': _remind,
    };
    try {
      final r = widget.item == null
          ? await Outbox.instance.send('calendar', 'POST', '/student/calendar/personal', {...body, 'clientId': newClientId()})
          : await Outbox.instance.send('calendar', 'PUT', '/student/calendar/personal/${widget.item!['refId']}', body);
      if (!mounted) return;
      if (r == null) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('savedOffline'))));
      if (_remind != null) await Reminders.askPermission();
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  Future<void> _delete() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(title: Text(tr('deleteQ')), actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('cancel'))),
        TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('delete'), style: const TextStyle(color: kError))),
      ]),
    );
    if (ok != true) return;
    try {
      await Outbox.instance.send('calendar', 'DELETE', '/student/calendar/personal/${widget.item!['refId']}', {});
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) => Padding(
        padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
        child: SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text(widget.item == null ? tr('addPlan') : tr('editPlan'), style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: kInk)),
              const SizedBox(height: 12),
              Wrap(spacing: 8, children: [
                for (final k in ['study', 'revision', 'personal'])
                  ChoiceChip(avatar: Icon(calIcon(k), size: 16, color: calColor(k)), label: Text(tr('cal_kind_$k')), selected: _kind == k, onSelected: (_) => setState(() => _kind = k)),
              ]),
              const SizedBox(height: 12),
              TextField(controller: _title, maxLength: 200, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(labelText: tr('planTitle'), hintText: _kind == 'revision' ? tr('revisionHint') : tr('planHint'))),
              SwitchListTile(contentPadding: EdgeInsets.zero, title: Text(tr('allDay')), value: _allDay, onChanged: (v) => setState(() => _allDay = v)),
              Row(children: [
                Expanded(child: OutlinedButton.icon(onPressed: _pickDate, icon: const Icon(Icons.calendar_today_rounded, size: 18), label: Text(DateFormat('d MMM y').format(_start)))),
                if (!_allDay) ...[const SizedBox(width: 8), Expanded(child: OutlinedButton.icon(onPressed: () => _pickTime(false), icon: const Icon(Icons.schedule_rounded, size: 18), label: Text(DateFormat('h:mm a').format(_start))))],
              ]),
              if (!_allDay) ...[
                const SizedBox(height: 8),
                OutlinedButton.icon(onPressed: () => _pickTime(true), icon: const Icon(Icons.timelapse_rounded, size: 18), label: Text(_end == null ? tr('addEndTime') : '${tr('endsAt')} ${DateFormat('h:mm a').format(_end!)}')),
              ],
              const SizedBox(height: 12),
              DropdownButtonFormField<int?>(
                initialValue: _remind,
                decoration: InputDecoration(labelText: tr('reminder'), prefixIcon: const Icon(Icons.notifications_active_outlined)),
                items: [
                  DropdownMenuItem<int?>(value: null, child: Text(tr('noReminder'))),
                  for (final m in [0, 10, 30, 60, 1440]) DropdownMenuItem<int?>(value: m, child: Text(m == 0 ? tr('atStart') : m == 1440 ? tr('dayBefore') : tr('minBefore', {'n': '$m'}))),
                ],
                onChanged: (v) => setState(() => _remind = v),
              ),
              const SizedBox(height: 12),
              TextField(controller: _note, minLines: 2, maxLines: 5, maxLength: 2000, decoration: InputDecoration(labelText: tr('noteOptional'), alignLabelWithHint: true)),
              const SizedBox(height: 8),
              FilledButton(onPressed: _busy ? null : _save, child: _busy ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : Text(tr('save'))),
              if (widget.item != null) TextButton.icon(onPressed: _delete, icon: const Icon(Icons.delete_outline, color: kError), label: Text(tr('delete'), style: const TextStyle(color: kError))),
            ]),
          ),
        ),
      );
}

class _CalAction {
  _CalAction(this.icon, this.label, this.go);
  final IconData icon;
  final String label;
  final VoidCallback go;
  bool primary = false;
}
