import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/cached_image.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import 'ai_tutor_screen.dart';
import 'study_screen.dart' show openMaterial;

/// The published syllabus: subject > chapter > topic > subtopic, with topic completion, material, notes and video.
class SyllabusView extends StatefulWidget {
  const SyllabusView({super.key});

  @override
  State<SyllabusView> createState() => _SyllabusViewState();
}

class _SyllabusViewState extends State<SyllabusView> {
  Future<List<Map<String, dynamic>>> _load() async => ((await Api.instance.get('/student/syllabus'))['data'] as List).cast<Map<String, dynamic>>();

  /// Marks a topic done / not done on the server; the tree updates locally so the list does not jump.
  Future<void> _toggle(Map<String, dynamic> topic) async {
    final was = topic['done'] == true;
    setState(() => topic['done'] = !was);
    try {
      await Api.instance.put('/student/syllabus/topics/${topic['_id']}', {'done': !was});
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => topic['done'] = was);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  int _count(List topics, bool done) => topics.fold<int>(0, (a, t) {
        final m = t as Map<String, dynamic>;
        return a + (done ? (m['done'] == true ? 1 : 0) : 1) + _count(m['children'] as List, done);
      });

  @override
  Widget build(BuildContext context) {
    return AsyncView<List<Map<String, dynamic>>>(
      load: _load,
      builder: (context, subjects) {
        if (subjects.isEmpty) return PageList(children: [const SizedBox(height: 20), Card(child: EmptyNote(tr('syllabusNotPublished')))]);
        return PageList(
          children: [
            const SizedBox(height: 6),
            for (final s in subjects) ...[
              Card(
                clipBehavior: Clip.antiAlias,
                child: Theme(
                  data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
                  child: ExpansionTile(
                    leading: _SubjectIcon(subject: s),
                    title: Text(loc(s['name']), style: const TextStyle(fontWeight: FontWeight.w800)),
                    subtitle: Builder(builder: (_) {
                      final chapters = (s['chapters'] as List).cast<Map<String, dynamic>>();
                      final total = chapters.fold<int>(0, (a, c) => a + _count(c['topics'] as List, false));
                      final done = chapters.fold<int>(0, (a, c) => a + _count(c['topics'] as List, true));
                      return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${tr('chaptersCount', {'n': '${chapters.length}'})} · ${tr('topicsDone', {'a': '$done', 'b': '$total'})}', style: const TextStyle(fontSize: 12.5)),
                        const SizedBox(height: 6),
                        ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: total == 0 ? 0 : done / total, minHeight: 5, color: kOrange, backgroundColor: kPeachStrong)),
                      ]);
                    }),
                    childrenPadding: const EdgeInsets.fromLTRB(8, 0, 8, 10),
                    children: [
                      for (final c in (s['chapters'] as List).cast<Map<String, dynamic>>())
                        Theme(
                          data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
                          child: ExpansionTile(
                            tilePadding: const EdgeInsets.symmetric(horizontal: 10),
                            title: Text(loc(c['name']), style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15)),
                            subtitle: Text(tr('topicsDone', {'a': '${_count(c['topics'] as List, true)}', 'b': '${_count(c['topics'] as List, false)}'}), style: const TextStyle(fontSize: 12)),
                            childrenPadding: const EdgeInsets.only(left: 6),
                            children: [for (final t in (c['topics'] as List).cast<Map<String, dynamic>>()) _TopicTile(topic: t, depth: 0, onToggle: _toggle)],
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

class _SubjectIcon extends StatelessWidget {
  const _SubjectIcon({required this.subject});
  final Map<String, dynamic> subject;

  @override
  Widget build(BuildContext context) {
    final img = (subject['image'] as String?) ?? '';
    return ClipRRect(
      borderRadius: BorderRadius.circular(10),
      child: SizedBox(
        width: 46,
        height: 46,
        child: img.isEmpty
            ? Container(color: kPeachSoft, child: const Icon(Icons.menu_book_rounded, color: kBrand))
            : AppImage(resolveUrl(img), fit: BoxFit.cover, error: Container(color: kPeachSoft, child: const Icon(Icons.menu_book_rounded, color: kBrand))),
      ),
    );
  }
}

class _TopicTile extends StatelessWidget {
  const _TopicTile({required this.topic, required this.depth, required this.onToggle});
  final Map<String, dynamic> topic;
  final int depth;
  final Future<void> Function(Map<String, dynamic>) onToggle;

  String _diff(String? d) => d == 'easy' ? tr('diffEasy') : d == 'hard' ? tr('diffHard') : tr('diffMedium');

  @override
  Widget build(BuildContext context) {
    final children = (topic['children'] as List).cast<Map<String, dynamic>>();
    final materials = (topic['materials'] as List).cast<Map<String, dynamic>>();
    final notes = ((topic['notes'] as String?) ?? '').trim();
    final desc = ((topic['description'] as String?) ?? '').trim();
    final video = ((topic['videoUrl'] as String?) ?? '').trim();
    final minutes = (topic['estimatedMinutes'] as num?)?.toInt() ?? 0;
    final questions = (topic['questions'] as num?)?.toInt() ?? 0;
    final accuracy = topic['accuracy'] as num?;

    final header = Row(children: [
      Checkbox(value: topic['done'] == true, activeColor: kOrange, visualDensity: VisualDensity.compact, onChanged: (_) => onToggle(topic)),
      Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(loc(topic['name']), style: TextStyle(fontWeight: FontWeight.w700, color: kInk, decoration: topic['done'] == true ? TextDecoration.lineThrough : null)),
          const SizedBox(height: 2),
          Wrap(spacing: 10, children: [
            Text(_diff(topic['difficulty'] as String?), style: TextStyle(fontSize: 11.5, color: kMuted)),
            if (minutes > 0) Text(tr('minutes', {'n': '$minutes'}), style: TextStyle(fontSize: 11.5, color: kMuted)),
            if (questions > 0) Text(tr('practiceQs', {'n': '$questions'}), style: TextStyle(fontSize: 11.5, color: kMuted)),
            if (accuracy != null) Text(tr('accuracyN', {'n': '${accuracy.round()}'}), style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700, color: accuracy >= 60 ? const Color(0xFF059669) : const Color(0xFFD97706))),
          ]),
        ]),
      ),
    ]);

    return Theme(
      data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
      child: Padding(
        padding: EdgeInsets.only(left: depth * 12.0),
        child: ExpansionTile(
          tilePadding: const EdgeInsets.only(right: 6),
          title: header,
          childrenPadding: const EdgeInsets.fromLTRB(12, 0, 6, 8),
          expandedCrossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (desc.isNotEmpty) Padding(padding: const EdgeInsets.only(bottom: 8), child: Text(desc, style: TextStyle(color: kMuted, height: 1.4))),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => AiTutorScreen(topicId: '${topic['_id']}', topicName: loc(topic['name'])))),
                icon: const Icon(Icons.auto_awesome, size: 18, color: Color(0xFFB45309)),
                label: Text(tr('aiAskTopic'), style: const TextStyle(color: Color(0xFFB45309), fontWeight: FontWeight.w700)),
              ),
            ),
            if (video.isNotEmpty)
              Align(
                alignment: Alignment.centerLeft,
                child: OutlinedButton.icon(
                  onPressed: () => launchUrl(Uri.parse(video), mode: LaunchMode.externalApplication),
                  icon: const Icon(Icons.play_circle_outline, size: 18),
                  label: Text(tr('videoLecture')),
                ),
              ),
            for (final m in materials)
              ListTile(
                dense: true,
                contentPadding: EdgeInsets.zero,
                leading: Icon(m['type'] == 'video' ? Icons.play_circle_fill : Icons.description_outlined, color: kBrand),
                title: Text(loc(m['title']), style: const TextStyle(fontWeight: FontWeight.w600)),
                subtitle: Text(tr('type_${m['type']}'), style: const TextStyle(fontSize: 11.5)),
                onTap: () => openMaterial(context, m),
              ),
            if (notes.isNotEmpty)
              Container(
                width: double.infinity,
                margin: const EdgeInsets.only(top: 6),
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(10)),
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(tr('refNotes'), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kMuted)),
                  const SizedBox(height: 4),
                  Text(notes, style: const TextStyle(height: 1.4)),
                ]),
              ),
            for (final k in children) _TopicTile(topic: k, depth: depth + 1, onToggle: onToggle),
          ],
        ),
      ),
    );
  }
}
