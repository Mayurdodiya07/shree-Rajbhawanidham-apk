import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/cached_image.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import '../widgets/avatar.dart' show initialsOf;
import 'calendar_screen.dart';
import 'notice_detail_screen.dart';

/// "My Batch": everything the admin set up for the student's own batch - banner, course details, official syllabus,
/// study roadmap and exam pattern documents, and shortcuts to the batch's tests, materials and results.
/// Only the student's batch is ever shown; a section that is not uploaded yet shows an empty message.
class BatchScreen extends StatelessWidget {
  const BatchScreen({super.key, this.onOpenTab});

  /// switches the bottom tab of the shell (1 roadmap, 2 tests, 3 study); the screen is closed first
  final void Function(int tab)? onOpenTab;

  static final _kinds = [
    ('syllabus', Icons.menu_book_rounded, Color(0xFF2563EB)),
    ('roadmap', Icons.route_rounded, Color(0xFF059669)),
    ('exam_pattern', Icons.fact_check_rounded, Color(0xFFB45309)),
    ('course', Icons.school_rounded, Color(0xFF7C3AED)),
    ('other', Icons.folder_rounded, kMuted),
  ];

  Future<Map<String, dynamic>> _load() async => (await Api.instance.get('/student/batch'))['data'] as Map<String, dynamic>;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: BrandAppBar(title: tr('myBatch')),
      body: AsyncView<Map<String, dynamic>>(
        load: _load,
        builder: (context, d) => ListView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
          children: [
            BatchDetails(
              data: d,
              onOpenTab: (i) {
                Navigator.of(context).pop();
                onOpenTab?.call(i);
              },
            ),
          ],
        ),
      ),
    );
  }
}

/// Everything about the student's batch (data = GET /student/batch): banner, batch period, course details, content
/// shortcuts and the official documents. Used by the My Profile page ("My Batch" tab) and the stand-alone screen.
class BatchDetails extends StatelessWidget {
  const BatchDetails({super.key, required this.data, this.onOpenTab});
  final Map<String, dynamic> data;
  final void Function(int tab)? onOpenTab;

  @override
  Widget build(BuildContext context) {
    final d = data;
    final batch = d['batch'] as Map<String, dynamic>?;
    if (batch == null) return _Empty(icon: Icons.groups_rounded, text: tr('noBatchYet'));
    final docs = ((d['documents'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final counts = ((d['counts'] as Map?) ?? const {}).cast<String, dynamic>();
    final tests = ((counts['tests'] as Map?) ?? const {}).cast<String, dynamic>();
    final materials = ((counts['materials'] as Map?) ?? const {}).cast<String, dynamic>();
    int n(Map<String, dynamic> m, List<String> keys) => keys.fold(0, (s, k) => s + ((m[k] as num?)?.toInt() ?? 0));
    final totalMaterials = materials.values.fold<int>(0, (s, v) => s + ((v as num?)?.toInt() ?? 0));
    final course = '${batch['courseDetails'] ?? ''}'.trim().isNotEmpty ? '${batch['courseDetails']}'.trim() : '${batch['description'] ?? ''}'.trim();
    void goTab(int i) => onOpenTab?.call(i);

    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      _Banner(batch: batch),
      const SizedBox(height: 12),
      _Period(batch: batch),
      const SizedBox(height: 16),
      _SectionTitle(tr('courseDetails'), Icons.info_outline_rounded),
      _Card(child: course.isEmpty ? Text(tr('notUploadedYet'), style: TextStyle(color: kMuted)) : Text(course, style: TextStyle(height: 1.5, color: kInk))),
      const SizedBox(height: 16),
      const _BatchExtras(),
      _SectionTitle(tr('batchContent'), Icons.dashboard_rounded),
      GridView.count(
        crossAxisCount: 3,
        shrinkWrap: true,
        padding: EdgeInsets.zero,
        physics: const NeverScrollableScrollPhysics(),
        mainAxisSpacing: 10,
        crossAxisSpacing: 10,
        childAspectRatio: 0.95,
        children: [
          _Shortcut(Icons.quiz_rounded, const Color(0xFF2563EB), tr('onlineTests'), n(tests, const ['daily', 'subject', 'full_length', 'mains_mock', 'pyq']), () => goTab(2)),
          _Shortcut(Icons.timer_rounded, const Color(0xFFDC2626), tr('mockTests'), n(tests, const ['full_length', 'mains_mock']), () => goTab(2)),
          _Shortcut(Icons.edit_note_rounded, const Color(0xFF059669), tr('practiceTests'), n(tests, const ['daily', 'subject']), () => goTab(2)),
          _Shortcut(Icons.history_edu_rounded, const Color(0xFFB45309), tr('pyqPapers'), n(tests, const ['pyq']), () => goTab(2)),
          _Shortcut(Icons.library_books_rounded, const Color(0xFF7C3AED), tr('studyMaterial'), totalMaterials, () => goTab(3)),
          _Shortcut(Icons.insights_rounded, const Color(0xFF0D9488), tr('resultsPerformance'), (counts['attempts'] as num?)?.toInt() ?? 0, () => goTab(2),
              sub: counts['avgPercent'] == null ? null : '${counts['avgPercent']}%'),
        ],
      ),
      if (((counts['roadmapQuarters'] as num?)?.toInt() ?? 0) > 0) ...[
        const SizedBox(height: 10),
        _Card(
          onTap: () => goTab(1),
          child: Row(children: [
            const Icon(Icons.calendar_month_rounded, color: kOrange),
            const SizedBox(width: 10),
            Expanded(child: Text(tr('openStudyPlan'), style: TextStyle(fontWeight: FontWeight.w700, color: kInk))),
            Icon(Icons.chevron_right_rounded, color: kMuted),
          ]),
        ),
      ],
      for (final k in BatchScreen._kinds) ...[
        const SizedBox(height: 16),
        _SectionTitle(tr('bdoc_${k.$1}'), k.$2, color: k.$3),
        _DocList(docs: docs.where((x) => x['kind'] == k.$1).toList(), color: k.$3),
      ],
    ]);
  }
}

/// Batch start / end, total duration, how far along it is and the days left
class _Period extends StatelessWidget {
  const _Period({required this.batch});
  final Map<String, dynamic> batch;

  @override
  Widget build(BuildContext context) {
    final start = parseDate(batch['startDate']);
    final end = parseDate(batch['endDate']);
    final now = DateTime.now();
    String span(int days) {
      final y = days ~/ 365, m = (days % 365) ~/ 30;
      return [if (y > 0) tr('nYears', {'n': '$y'}), if (m > 0) tr('nMonths', {'n': '$m'}), if (y == 0 && m == 0) tr('days', {'n': '$days'})].join(' ');
    }

    Widget cell(String label, String value) => Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(label, style: TextStyle(fontSize: 11.5, color: kMuted)),
            const SizedBox(height: 2),
            Text(value, style: TextStyle(fontWeight: FontWeight.w800, color: kInk)),
          ]),
        );
    final total = start != null && end != null ? end.difference(start).inDays : null;
    final done = start != null && total != null && total > 0 ? (now.difference(start).inDays / total).clamp(0.0, 1.0) : null;
    final left = end?.difference(now).inDays;
    final status = start != null && now.isBefore(start) ? tr('batchUpcoming') : end != null && now.isAfter(end) ? tr('batchCompleted') : tr('batchRunning');
    return _Card(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          const Icon(Icons.date_range_rounded, color: kOrange, size: 20),
          const SizedBox(width: 8),
          Expanded(child: Text(tr('batchPeriod'), style: TextStyle(fontWeight: FontWeight.w900, color: kInk))),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
            decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(10)),
            child: Text(status, style: const TextStyle(fontSize: 11.5, fontWeight: FontWeight.w800, color: kOrange)),
          ),
        ]),
        const SizedBox(height: 12),
        Row(children: [
          cell(tr('batchStarted'), start != null ? fmtDate(start) : '-'),
          cell(tr('batchEnds'), end != null ? fmtDate(end) : '-'),
          cell(tr('batchDuration'), total != null ? span(total) : '-'),
        ]),
        if (done != null) ...[
          const SizedBox(height: 12),
          ClipRRect(borderRadius: BorderRadius.circular(6), child: LinearProgressIndicator(value: done, minHeight: 7, color: kOrange, backgroundColor: kPeachStrong)),
          const SizedBox(height: 6),
          Text(
            [tr('pctDone', {'p': '${(done * 100).round()}'}), if (left != null && left > 0) tr('daysLeftN', {'n': '$left'})].join(' · '),
            style: TextStyle(fontSize: 12, color: kMuted),
          ),
        ],
      ]),
    );
  }
}

class _Banner extends StatelessWidget {
  const _Banner({required this.batch});
  final Map<String, dynamic> batch;

  @override
  Widget build(BuildContext context) {
    final img = resolveUrl(batch['banner'] as String?);
    final start = parseDate(batch['startDate']);
    final end = parseDate(batch['endDate']);
    final exam = '${batch['examName'] ?? ''}'.trim();
    final info = Padding(
      padding: const EdgeInsets.all(16),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisAlignment: MainAxisAlignment.end, children: [
        Text('${batch['name']}', style: const TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w900, shadows: [Shadow(blurRadius: 6, color: Colors.black45)])),
        if (exam.isNotEmpty) Text(exam, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w600, shadows: [Shadow(blurRadius: 6, color: Colors.black45)])),
        if (start != null)
          Text('${fmtDate(start)}${end != null ? ' - ${fmtDate(end)}' : ''}', style: const TextStyle(color: Colors.white70, fontSize: 12, shadows: [Shadow(blurRadius: 6, color: Colors.black45)])),
      ]),
    );
    return ClipRRect(
      borderRadius: BorderRadius.circular(20),
      child: AspectRatio(
        aspectRatio: 16 / 8,
        child: Stack(fit: StackFit.expand, children: [
          if (img.isNotEmpty)
            AppImage(img, fit: BoxFit.cover, error: const _Gradient())
          else
            const _Gradient(),
          if (img.isNotEmpty)
            const DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topCenter, end: Alignment.bottomCenter, colors: [Colors.transparent, Color(0x99000000)]))),
          info,
        ]),
      ),
    );
  }
}

class _Gradient extends StatelessWidget {
  const _Gradient();
  @override
  Widget build(BuildContext context) => const DecoratedBox(decoration: BoxDecoration(gradient: LinearGradient(colors: [Color(0xFFF07A12), Color(0xFFB94708)], begin: Alignment.topLeft, end: Alignment.bottomRight)));
}

class _SectionTitle extends StatelessWidget {
  const _SectionTitle(this.text, this.icon, {this.color = kOrange});
  final String text;
  final IconData icon;
  final Color color;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Row(children: [Icon(icon, size: 20, color: color), const SizedBox(width: 8), Text(text, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w900, color: kInk))]),
      );
}

class _Card extends StatelessWidget {
  const _Card({required this.child, this.onTap});
  final Widget child;
  final VoidCallback? onTap;
  @override
  Widget build(BuildContext context) => Material(
        color: kSurface,
        borderRadius: BorderRadius.circular(16),
        child: InkWell(
          borderRadius: BorderRadius.circular(16),
          onTap: onTap,
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: kBorder)),
            child: child,
          ),
        ),
      );
}

class _Shortcut extends StatelessWidget {
  const _Shortcut(this.icon, this.color, this.label, this.count, this.onTap, {this.sub});
  final IconData icon;
  final Color color;
  final String label;
  final int count;
  final VoidCallback onTap;
  final String? sub;
  @override
  Widget build(BuildContext context) => _Card(
        onTap: onTap,
        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
          CircleAvatar(radius: 18, backgroundColor: color.withValues(alpha: 0.12), child: Icon(icon, color: color, size: 20)),
          const SizedBox(height: 6),
          Text(sub ?? '$count', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 16, color: kInk)),
          Text(label, maxLines: 2, textAlign: TextAlign.center, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: kMuted, height: 1.2)),
        ]),
      );
}

final _image = RegExp(r'\.(png|jpe?g|webp|gif)(\?|$)', caseSensitive: false);

class _DocList extends StatelessWidget {
  const _DocList({required this.docs, required this.color});
  final List<Map<String, dynamic>> docs;
  final Color color;

  Future<void> _open(BuildContext context, Map<String, dynamic> doc) async {
    final url = resolveUrl(doc['url'] as String?);
    if (url.isEmpty) return;
    if (_image.hasMatch(url)) {
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => _ImageViewer(title: '${doc['title']}', url: url)));
      return;
    }
    final ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
    if (!ok && context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('cannotOpenFile'))));
  }

  @override
  Widget build(BuildContext context) {
    if (docs.isEmpty) {
      return _Card(child: Row(children: [Icon(Icons.hourglass_empty_rounded, color: kMuted, size: 20), const SizedBox(width: 10), Expanded(child: Text(tr('notUploadedYet'), style: TextStyle(color: kMuted)))]));
    }
    // keep the admin's grouping (section) and order
    final groups = <String, List<Map<String, dynamic>>>{};
    for (final x in docs) {
      groups.putIfAbsent('${x['section'] ?? ''}'.trim(), () => []).add(x);
    }
    return Column(children: [
      for (final g in groups.entries) ...[
        if (g.key.isNotEmpty)
          Align(alignment: Alignment.centerLeft, child: Padding(padding: const EdgeInsets.only(top: 4, bottom: 6, left: 2), child: Text(g.key, style: TextStyle(fontWeight: FontWeight.w800, color: color)))),
        for (final doc in g.value)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _Card(
              onTap: () => _open(context, doc),
              child: Row(children: [
                Container(
                  width: 42,
                  height: 42,
                  decoration: BoxDecoration(color: color.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(10)),
                  child: Icon(_image.hasMatch('${doc['url']}') ? Icons.image_rounded : Icons.picture_as_pdf_rounded, color: color),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text('${doc['title']}', style: TextStyle(fontWeight: FontWeight.w700, color: kInk)),
                    if ('${doc['description'] ?? ''}'.trim().isNotEmpty) Text('${doc['description']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: kMuted)),
                  ]),
                ),
                Icon(Icons.open_in_new_rounded, color: kMuted, size: 18),
              ]),
            ),
          ),
      ],
    ]);
  }
}

class _ImageViewer extends StatelessWidget {
  const _ImageViewer({required this.title, required this.url});
  final String title;
  final String url;
  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: Colors.black,
        appBar: BrandAppBar(title: title),
        body: InteractiveViewer(
          maxScale: 6,
          child: Center(child: Image.network(url, fit: BoxFit.contain, errorBuilder: (_, _, _) => Text(tr('cannotOpenFile'), style: const TextStyle(color: Colors.white)))),
        ),
      );
}

class _Empty extends StatelessWidget {
  const _Empty({required this.icon, required this.text});
  final IconData icon;
  final String text;
  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(mainAxisSize: MainAxisSize.min, children: [Icon(icon, size: 56, color: kMuted), const SizedBox(height: 12), Text(text, textAlign: TextAlign.center, style: TextStyle(color: kMuted))]),
        ),
      );
}


/// Teachers in charge, the next two weeks of classes / events, batch announcements and subjects (/student/batch/extra).
class _BatchExtras extends StatefulWidget {
  const _BatchExtras();

  @override
  State<_BatchExtras> createState() => _BatchExtrasState();
}

class _BatchExtrasState extends State<_BatchExtras> {
  Map<String, dynamic>? _d;

  @override
  void initState() {
    super.initState();
    Api.instance.get('/student/batch/extra').then((r) {
      if (mounted) setState(() => _d = (r['data'] as Map).cast<String, dynamic>());
    }).catchError((_) {});
  }

  @override
  Widget build(BuildContext context) {
    final d = _d;
    if (d == null) return const SizedBox.shrink();
    final teachers = ((d['teachers'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final schedule = ((d['schedule'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final notices = ((d['announcements'] as List?) ?? const []).cast<Map<String, dynamic>>();
    final subjects = ((d['subjects'] as List?) ?? const []).cast<Map<String, dynamic>>();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      if (teachers.isNotEmpty) ...[
        _SectionTitle(tr('batchTeachers'), Icons.co_present_rounded, color: kAccentBlue),
        _Card(
          child: Wrap(spacing: 10, runSpacing: 10, children: [
            for (final t in teachers)
              Row(mainAxisSize: MainAxisSize.min, children: [
                CircleAvatar(
                  radius: 18,
                  backgroundColor: kPeachSoft,
                  backgroundImage: (t['avatar'] as String?)?.isNotEmpty == true ? NetworkImage(resolveUrl(t['avatar'] as String)) : null,
                  child: (t['avatar'] as String?)?.isNotEmpty == true ? null : Text(initialsOf('${t['name']}'), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kBrand)),
                ),
                const SizedBox(width: 8),
                Text('${t['name']}', style: TextStyle(fontWeight: FontWeight.w700, color: kInk)),
              ]),
          ]),
        ),
        const SizedBox(height: 16),
      ],
      _SectionTitle(tr('batchSchedule'), Icons.event_note_rounded, color: kAccentTeal),
      _Card(
        onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CalendarScreen())),
        child: schedule.isEmpty
            ? Text(tr('noScheduleSoon'), style: TextStyle(color: kMuted))
            : Column(children: [
                for (final e in schedule.take(6))
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 4),
                    child: Row(children: [
                      Icon(calIcon(e['kind'] as String?), size: 18, color: calColor(e['kind'] as String?)),
                      const SizedBox(width: 10),
                      Expanded(child: Text(loc(e['title']), maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w600, color: kInk))),
                      Text(fmtDateTime(e['startAt']), style: TextStyle(fontSize: 12, color: kMuted)),
                    ]),
                  ),
              ]),
      ),
      const SizedBox(height: 16),
      if (notices.isNotEmpty) ...[
        _SectionTitle(tr('batchAnnouncements'), Icons.campaign_rounded),
        for (final n in notices)
          Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: _Card(
              onTap: () => openNotice(context, n),
              child: Row(children: [
                Icon(n['priority'] == 'urgent' ? Icons.priority_high_rounded : Icons.campaign_outlined, color: n['priority'] == 'urgent' ? kError : kOrange),
                const SizedBox(width: 10),
                Expanded(child: Text(loc(n['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w600, color: kInk))),
                Text(fmtDate(n['publishAt']), style: TextStyle(fontSize: 12, color: kMuted)),
              ]),
            ),
          ),
        const SizedBox(height: 8),
      ],
      if (subjects.isNotEmpty) ...[
        _SectionTitle(tr('batchSubjects'), Icons.menu_book_rounded, color: kAccentPurple),
        Wrap(spacing: 8, runSpacing: 8, children: [for (final s in subjects) Chip(label: Text(loc(s['name'])))]),
        const SizedBox(height: 16),
      ],
    ]);
  }
}
