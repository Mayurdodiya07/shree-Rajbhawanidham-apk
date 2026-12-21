import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/cached_image.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../widgets/download_button.dart';
import '../widgets/subject_badge.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import '../widgets/ui_kit.dart';
import 'doubts_screen.dart';
import 'notes_screen.dart';
import 'syllabus_view.dart';
import 'video_player_screen.dart';

const _typeIcons = {
  'book': Icons.menu_book,
  'notes': Icons.sticky_note_2,
  'pdf': Icons.picture_as_pdf,
  'video': Icons.play_circle_fill,
  'current_affairs': Icons.newspaper,
  'link': Icons.link,
};

String typeName(String? t) => tr('type_${t ?? 'pdf'}');

class _StudyData {
  _StudyData(this.subjects, this.materials, this.progress, this.saved, this.overview);
  final List<Map<String, dynamic>> subjects;
  final List<Map<String, dynamic>> materials;
  final Map<String, Map<String, dynamic>> progress; // material id -> progress row
  final Set<String> saved;
  final Map<String, Map<String, dynamic>> overview; // subject id -> {total, completed, byType}
}

/// Opens a study item: videos in the in-app player (resuming), files and links outside.
Future<void> openMaterial(BuildContext context, Map<String, dynamic> m, {int startSeconds = 0}) async {
  final url = resolveUrl(m['url'] as String?);
  final hasDesc = ((m['description'] as String?) ?? '').trim().isNotEmpty;
  if (url.isEmpty) {
    if (hasDesc) await Navigator.of(context).push(MaterialPageRoute(builder: (_) => _MaterialDetail(item: m)));
    return;
  }
  if (_playsInApp(m, url)) {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => VideoPlayerScreen(id: '${m['_id']}', title: loc(m['title']), url: url, startSeconds: startSeconds)));
    return;
  }
  // Opening a document or link is recorded as "recently opened" (never as completed)
  Api.instance.post('/student/progress', {'material': m['_id'], 'position': 0, 'duration': 0, 'watched': 0}).catchError((_) => <String, dynamic>{});
  final ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('cannotOpenFile'))));
}

final _videoFile = RegExp(r'\.(mp4|m4v|webm|mkv)(\?|$)', caseSensitive: false);
final _externalVideoHosts = RegExp(r'(youtube\.com|youtu\.be|vimeo\.com|drive\.google\.com)', caseSensitive: false);

/// Video files (uploaded from the admin panel, or a direct .mp4 link) play inside the app.
/// YouTube / Vimeo / Drive links cannot be played by the in-app player, so they open outside.
bool _playsInApp(Map<String, dynamic> m, String url) {
  if (_externalVideoHosts.hasMatch(url)) return false;
  return _videoFile.hasMatch(url) || (m['type'] == 'video' && url.startsWith(ServerConfig.url));
}

class StudyScreen extends StatefulWidget {
  const StudyScreen({super.key});

  @override
  State<StudyScreen> createState() => _StudyScreenState();
}

class _StudyScreenState extends State<StudyScreen> {
  String _q = '';
  String? _subject;
  String _tab = 'all';
  int _reload = 0;
  String? _type; // material type filter on the "Materials" tab

  Future<_StudyData> _load() async {
    final res = await Future.wait([
      Api.instance.get('/student/subjects'),
      Api.instance.get('/student/materials', query: {'limit': 200}),
      Api.instance.get('/student/progress').catchError((_) => <String, dynamic>{'data': <dynamic>[]}),
      Api.instance.get('/student/bookmarks').catchError((_) => <String, dynamic>{'data': <dynamic>[]}),
      Api.instance.get('/student/study/overview').catchError((_) => <String, dynamic>{'data': <String, dynamic>{'subjects': <dynamic>[]}}),
    ]);
    final overview = {for (final o in (((res[4]['data'] as Map)['subjects'] as List?) ?? const []).cast<Map<String, dynamic>>()) '${o['_id']}': o};
    final progress = {for (final p in (res[2]['data'] as List).cast<Map<String, dynamic>>()) '${p['material']}': p};
    final saved = {for (final b in (res[3]['data'] as List).cast<Map<String, dynamic>>()) '${b['_id']}'};
    return _StudyData((res[0]['data'] as List).cast<Map<String, dynamic>>(), (res[1]['data'] as List).cast<Map<String, dynamic>>(), progress, saved, overview);
  }

  Future<void> _toggleSave(_StudyData data, Map<String, dynamic> m) async {
    final id = '${m['_id']}';
    final was = data.saved.contains(id);
    setState(() => was ? data.saved.remove(id) : data.saved.add(id));
    try {
      await (was ? Api.instance.delete('/student/bookmarks/$id') : Api.instance.put('/student/bookmarks/$id'));
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => was ? data.saved.add(id) : data.saved.remove(id));
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  Future<void> _open(_StudyData data, Map<String, dynamic> m) async {
    final start = (data.progress['${m['_id']}']?['positionSeconds'] as num?)?.toInt() ?? 0;
    await openMaterial(context, m, startSeconds: start);
    if (mounted) setState(() => _reload++);
  }

  @override
  Widget build(BuildContext context) {
    final session = Session.instance;
    return AsyncView<_StudyData>(
      key: ValueKey(_reload),
      load: _load,
      builder: (context, data) {
        final term = _q.trim().toLowerCase();
        bool matches(Map<String, dynamic> m) {
          if (_subject != null && (m['subject'] as Map?)?['_id'] != _subject) return false;
          if (term.isEmpty) return true;
          final hay = '${loc(m['title'])} ${(m['subject'] as Map?) == null ? '' : loc((m['subject'] as Map)['name'])} ${m['instructor'] ?? ''} ${m['description'] ?? ''}'.toLowerCase();
          return hay.contains(term);
        }

        var items = data.materials.where(matches).toList();
        if (_tab == 'lectures') items = items.where((m) => m['type'] == 'video').toList();
        if (_tab == 'materials') {
          items = items.where((m) => m['type'] != 'video' && (_type == null || m['type'] == _type)).toList();
        }
        if (_tab == 'saved') items = items.where((m) => data.saved.contains('${m['_id']}')).toList();
        if (_tab == 'recent') {
          final order = data.progress.entries.toList()..sort((a, b) => '${b.value['lastWatchedAt']}'.compareTo('${a.value['lastWatchedAt']}'));
          final rank = {for (var i = 0; i < order.length; i++) order[i].key: i};
          items = items.where((m) => rank.containsKey('${m['_id']}')).toList()..sort((a, b) => rank['${a['_id']}']!.compareTo(rank['${b['_id']}']!));
        }
        final activeSubject = data.subjects.where((s) => s['_id'] == _subject).firstOrNull;
        // the lecture watched most recently and not finished yet
        final byRecent = data.progress.values.where((p) => p['completed'] != true && ((p['positionSeconds'] as num?) ?? 0) > 0).toList()..sort((a, b) => '${b['lastWatchedAt']}'.compareTo('${a['lastWatchedAt']}'));
        final resume = byRecent.map((p) => data.materials.where((m) => m['_id'] == p['material']).firstOrNull).whereType<Map<String, dynamic>>().firstOrNull;

        return PageList(
          children: [
            const SizedBox(height: 6),
            TextField(
              onChanged: (v) => setState(() => _q = v),
              decoration: InputDecoration(hintText: tr('searchStudy'), prefixIcon: const Icon(Icons.search), contentPadding: const EdgeInsets.symmetric(vertical: 12)),
            ),
            if (resume != null) ...[
              const SizedBox(height: 12),
              _ContinueCard(m: resume, progress: data.progress['${resume['_id']}']!, onTap: () => _open(data, resume)),
            ],
            const SizedBox(height: 12),
            Row(children: [
              Expanded(child: _Shortcut(icon: Icons.account_tree_rounded, color: kAccentBlue, label: tr('topicWise'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => Scaffold(appBar: BrandAppBar(title: tr('topicWise')), body: const SyllabusView()))))),
              const SizedBox(width: 8),
              Expanded(child: _Shortcut(icon: Icons.sticky_note_2_rounded, color: kAccentTeal, label: tr('myNotes'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NotesScreen())))),
              const SizedBox(width: 8),
              Expanded(child: _Shortcut(icon: Icons.forum_rounded, color: kAccentPurple, label: tr('askDoubt'), onTap: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const DoubtsScreen())))),
            ]),
            const SizedBox(height: 12),
            ListenableBuilder(
              listenable: session,
              builder: (_, _) => Row(
                children: [
                  for (final l in const [('en', 'English'), ('gu', 'ગુજરાતી'), ('hi', 'हिन्दी')])
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ChoiceChip(
                          showCheckmark: false,
                          label: SizedBox(width: double.infinity, child: Text(l.$2, textAlign: TextAlign.center)),
                          selected: session.lang == l.$1,
                          selectedColor: kOrange,
                          labelStyle: TextStyle(fontWeight: FontWeight.w700, color: session.lang == l.$1 ? Colors.white : kInk),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
                          onSelected: (_) => session.setLang(l.$1),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(children: [
                for (final t in const ['all', 'lectures', 'materials', 'saved', 'recent'])
                  Padding(
                    padding: const EdgeInsets.only(right: 8),
                    child: ChoiceChip(
                      showCheckmark: false,
                      label: Text(tr('tab_$t')),
                      selected: _tab == t,
                      selectedColor: kBrand,
                      labelStyle: TextStyle(fontWeight: FontWeight.w700, color: _tab == t ? Colors.white : kInk),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
                      onSelected: (_) => setState(() => _tab = t),
                    ),
                  ),
              ]),
            ),
            if (_tab == 'materials')
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(children: [
                    for (final t in const [null, 'pdf', 'notes', 'book', 'current_affairs', 'link'])
                      Padding(
                        padding: const EdgeInsets.only(right: 6),
                        child: FilterChip(
                          visualDensity: VisualDensity.compact,
                          showCheckmark: false,
                          label: Text(t == null ? tr('all') : typeName(t)),
                          selected: _type == t,
                          selectedColor: kPeachStrong,
                          onSelected: (_) => setState(() => _type = t),
                        ),
                      ),
                  ]),
                ),
              ),
            SectionTitle(tr('subjects'), action: _subject == null ? null : TextButton(onPressed: () => setState(() => _subject = null), child: Text(tr('showAll')))),
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              mainAxisSpacing: 10,
              crossAxisSpacing: 10,
              childAspectRatio: 1.85,
              children: [
                for (final s in data.subjects)
                  _SubjectTile(
                    subject: s,
                    count: data.materials.where((m) => (m['subject'] as Map?)?['_id'] == s['_id']).length,
                    completed: (data.overview['${s['_id']}']?['completed'] as num?)?.toInt() ?? 0,
                    videos: (((data.overview['${s['_id']}']?['byType'] as Map?) ?? const {})['video'] as num?)?.toInt() ?? 0,
                    selected: _subject == s['_id'],
                    onTap: () => setState(() => _subject = _subject == s['_id'] ? null : s['_id'] as String),
                  ),
              ],
            ),
            if (activeSubject != null) Padding(padding: const EdgeInsets.only(top: 10), child: Text('${tr('showing')}: ${loc(activeSubject['name'])}', style: TextStyle(color: kMuted, fontWeight: FontWeight.w600))),
            SectionTitle(tr('tab_$_tab')),
            if (data.subjects.isEmpty && data.materials.isEmpty) EmptyState(icon: Icons.auto_stories_outlined, title: tr('noStudyYet'), message: tr('noStudyYetHint')),
            if (items.isEmpty && data.materials.isNotEmpty) EmptyState(icon: _tab == 'saved' ? Icons.bookmark_border_rounded : (_tab == 'recent' ? Icons.history_rounded : Icons.search_off_rounded), title: _tab == 'saved' ? tr('nothingSaved') : (_tab == 'recent' ? tr('nothingRecent') : tr('nothingFound'))),
            for (final m in items) ...[
              _MaterialCard(
                m,
                progress: data.progress['${m['_id']}'],
                saved: data.saved.contains('${m['_id']}'),
                onSave: () => _toggleSave(data, m),
                onTap: () => _open(data, m),
              ),
              const SizedBox(height: 8),
            ],
          ],
        );
      },
    );
  }
}

class _SubjectTile extends StatelessWidget {
  const _SubjectTile({required this.subject, required this.count, required this.selected, required this.onTap, this.completed = 0, this.videos = 0});
  final Map<String, dynamic> subject;
  final int count;
  final int completed; // lectures watched to the end
  final int videos;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final image = resolveUrl(subject['image'] as String?);
    final fallback = SubjectBadge(size: 48, paper: subject['paper'] as String?, text: loc(subject['name'], lang: 'en'));
    return Material(
      color: kSurface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: selected ? kOrange : kPeachSoft, width: selected ? 2 : 1)),
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10),
          child: Row(children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: SizedBox(
                width: 48,
                height: 48,
                child: image.isEmpty ? fallback : AppImage(image, fit: BoxFit.cover, error: fallback),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Column(
                mainAxisAlignment: MainAxisAlignment.center,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(loc(subject['name']), maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 12.5, fontWeight: FontWeight.w700, height: 1.2)),
                  Text(tr('items', {'n': '$count'}), style: TextStyle(fontSize: 11, color: kMuted)),
                  if (videos > 0) ...[
                    const SizedBox(height: 4),
                    ClipRRect(borderRadius: BorderRadius.circular(3), child: LinearProgressIndicator(value: (completed / videos).clamp(0.0, 1.0), minHeight: 4, color: kSuccess, backgroundColor: kPeachSoft)),
                    const SizedBox(height: 2),
                    Text(tr('lecturesDone', {'a': '$completed', 'b': '$videos'}), style: TextStyle(fontSize: 10, color: kMuted)),
                  ],
                ],
              ),
            ),
          ]),
        ),
      ),
    );
  }
}

class _MaterialCard extends StatelessWidget {
  const _MaterialCard(this.m, {required this.onTap, required this.onSave, required this.saved, this.progress});
  final Map<String, dynamic> m;
  final Map<String, dynamic>? progress;
  final bool saved;
  final VoidCallback onTap;
  final VoidCallback onSave;

  @override
  Widget build(BuildContext context) {
    final isVideo = m['type'] == 'video';
    final thumb = resolveUrl(m['thumbnail'] as String?);
    final pos = (progress?['positionSeconds'] as num?)?.toInt() ?? 0;
    final dur = (progress?['durationSeconds'] as num?)?.toInt() ?? 0;
    final done = progress?['completed'] == true;
    final lang = (m['language'] ?? '').toString();
    final minutes = (m['durationMinutes'] as num?)?.toInt();
    final meta = [
      typeName(m['type'] as String?),
      if (m['subject'] is Map) loc((m['subject'] as Map)['name']),
      if ((m['instructor'] ?? '').toString().isNotEmpty) '${m['instructor']}',
      if ((m['part'] ?? '').toString().isNotEmpty) '${m['part']}',
      if (minutes != null && minutes > 0) tr('minutes', {'n': '$minutes'}),
    ].join(' · ');
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(14),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 10, 4, 10),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: SizedBox(
                width: isVideo ? 92 : 48,
                height: isVideo ? 60 : 48,
                child: thumb.isNotEmpty
                    ? AppImage(thumb, fit: BoxFit.cover, error: _iconBox(isVideo))
                    : _iconBox(isVideo),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(loc(m['title']), maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5, height: 1.25)),
                const SizedBox(height: 3),
                Text(meta, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(color: kMuted, fontSize: 12)),
                const SizedBox(height: 6),
                Wrap(spacing: 6, runSpacing: 4, children: [
                  if (lang.isNotEmpty) _Chip(lang == 'all' ? tr('allLanguages') : lang.toUpperCase(), kMuted),
                  if (done) _Chip(tr('watched'), const Color(0xFF059669)),
                  if (!done && isVideo && pos > 0) _Chip(tr('inProgress'), kOrange),
                ]),
                if (!done && isVideo && pos > 0 && dur > 0) ...[
                  const SizedBox(height: 6),
                  ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: (pos / dur).clamp(0.0, 1.0), minHeight: 4, color: kOrange, backgroundColor: kPeachStrong)),
                ],
              ]),
            ),
            if (canDownload(m)) DownloadButton(item: m),
            IconButton(
              tooltip: saved ? tr('removeSaved') : tr('save'),
              onPressed: onSave,
              icon: Icon(saved ? Icons.bookmark : Icons.bookmark_border, color: saved ? kOrange : kMuted),
            ),
          ]),
        ),
      ),
    );
  }

  Widget _iconBox(bool isVideo) => Container(
        color: isVideo ? kBrand : kPeachStrong,
        child: Icon(_typeIcons[m['type']] ?? Icons.description, color: isVideo ? Colors.white : kBrand),
      );
}

class _ContinueCard extends StatelessWidget {
  const _ContinueCard({required this.m, required this.progress, required this.onTap});
  final Map<String, dynamic> m;
  final Map<String, dynamic> progress;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final pos = (progress['positionSeconds'] as num?)?.toInt() ?? 0;
    final dur = (progress['durationSeconds'] as num?)?.toInt() ?? 0;
    return Material(
      color: kPeachSoft,
      borderRadius: BorderRadius.circular(kRadius),
      child: InkWell(
        borderRadius: BorderRadius.circular(kRadius),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Row(children: [
            Container(width: 46, height: 46, decoration: const BoxDecoration(color: kBrand, shape: BoxShape.circle), child: const Icon(Icons.play_arrow_rounded, color: Colors.white, size: 30)),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(tr('continueLearning'), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: kBrandText)),
                const SizedBox(height: 2),
                Text(loc(m['title']), maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w800, color: kInk)),
                if (dur > 0) ...[
                  const SizedBox(height: 6),
                  ClipRRect(borderRadius: BorderRadius.circular(3), child: LinearProgressIndicator(value: (pos / dur).clamp(0.0, 1.0), minHeight: 5, color: kOrange, backgroundColor: kSurface)),
                ],
              ]),
            ),
          ]),
        ),
      ),
    );
  }
}

class _Shortcut extends StatelessWidget {
  const _Shortcut({required this.icon, required this.color, required this.label, required this.onTap});
  final IconData icon;
  final Color color;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => Material(
        color: kSurface,
        borderRadius: BorderRadius.circular(kRadiusSmall),
        child: InkWell(
          borderRadius: BorderRadius.circular(kRadiusSmall),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 6),
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(kRadiusSmall), border: Border.all(color: kBorder)),
            child: Column(children: [
              Icon(icon, color: color),
              const SizedBox(height: 4),
              Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, fontWeight: FontWeight.w700, color: kInk)),
            ]),
          ),
        ),
      );
}

class _Chip extends StatelessWidget {
  const _Chip(this.text, this.color);
  final String text;
  final Color color;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 2),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(6)),
        child: Text(text, style: TextStyle(color: color, fontSize: 10.5, fontWeight: FontWeight.w800)),
      );
}

class _MaterialDetail extends StatelessWidget {
  const _MaterialDetail({required this.item});
  final Map<String, dynamic> item;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: typeName(item['type'] as String?)),
        body: ListView(
          padding: const EdgeInsets.all(18),
          children: [
            Text(loc(item['title']), style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: kInk, height: 1.3)),
            const SizedBox(height: 14),
            SelectableText('${item['description']}', style: const TextStyle(fontSize: 15, height: 1.55)),
          ],
        ),
      );
}
