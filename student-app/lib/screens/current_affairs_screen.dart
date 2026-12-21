import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/cached_image.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import 'reader_screen.dart';

const _langs = [('all', ''), ('gu', 'ગુજરાતી'), ('hi', 'हिन्दी'), ('en', 'English')];

String _langName(String code) => switch (code) { 'gu' => 'ગુજરાતી', 'hi' => 'हिन्दी', 'en' => 'English', _ => tr('allLanguages') };

/// Current affairs: today's videos and headlines (refreshed by the server), newspapers and free books - all opened inside the app.
class CurrentAffairsScreen extends StatefulWidget {
  const CurrentAffairsScreen({super.key});

  @override
  State<CurrentAffairsScreen> createState() => _CurrentAffairsScreenState();
}

class _CurrentAffairsScreenState extends State<CurrentAffairsScreen> {
  String _lang = 'all';

  void _open(String title, String url) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReaderScreen(title: title, url: url)));

  Widget _chips() => SizedBox(
        height: 46,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.fromLTRB(16, 6, 16, 6),
          children: [
            for (final l in _langs)
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(l.$1 == 'all' ? tr('allLanguages') : l.$2),
                  selected: _lang == l.$1,
                  selectedColor: kPeachStrong,
                  onSelected: (_) => setState(() => _lang = l.$1),
                ),
              ),
          ],
        ),
      );

  Widget _thumb(String? url, {double w = 120, double h = 68, bool play = false}) => ClipRRect(
        borderRadius: BorderRadius.circular(10),
        child: SizedBox(
          width: w,
          height: h,
          child: Stack(fit: StackFit.expand, children: [
            Container(color: kPeachSoft),
            if (url != null && url.isNotEmpty)
              AppImage(url, fit: BoxFit.cover),
            if (play) const Center(child: Icon(Icons.play_circle_fill, color: Colors.white, size: 34, shadows: [Shadow(blurRadius: 8, color: Colors.black54)])),
          ]),
        ),
      );

  Widget _items(String category) => AsyncView<List<Map<String, dynamic>>>(
        key: ValueKey('$category$_lang'),
        load: () async => ((await Api.instance.get('/student/current-affairs', query: {'category': category, 'limit': 40, if (_lang != 'all') 'language': _lang}))['data'] as List).cast<Map<String, dynamic>>(),
        builder: (context, items) {
          if (items.isEmpty) return PageList(children: [const SizedBox(height: 60), EmptyNote(tr('caEmpty'))]);
          final video = category == 'video';
          return PageList(children: [
            for (final i in items)
              Card(
                margin: const EdgeInsets.only(bottom: 10),
                clipBehavior: Clip.antiAlias,
                child: InkWell(
                  onTap: () => _open(loc(i['title']), video && i['videoId'] != null ? 'https://m.youtube.com/watch?v=${i['videoId']}' : i['link'] as String),
                  child: video
                      ? Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          AspectRatio(aspectRatio: 16 / 9, child: _thumb(i['thumbnail'] as String?, w: double.infinity, h: double.infinity, play: true)),
                          Padding(
                            padding: const EdgeInsets.fromLTRB(14, 10, 14, 12),
                            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                              Text('${i['title']}', maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, height: 1.3)),
                              const SizedBox(height: 4),
                              Text('${fmtDate(i['publishedAt'])} · ${i['sourceName'] ?? ''}', style: TextStyle(fontSize: 12, color: kMuted)),
                            ]),
                          ),
                        ])
                      : Padding(
                          padding: const EdgeInsets.all(12),
                          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                            Expanded(
                              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                                Text('${i['title']}', maxLines: 3, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, height: 1.3)),
                                if ((i['summary'] ?? '').toString().isNotEmpty) ...[
                                  const SizedBox(height: 4),
                                  Text('${i['summary']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: kMuted, height: 1.3)),
                                ],
                                const SizedBox(height: 6),
                                Text('${fmtDate(i['publishedAt'])} · ${i['sourceName'] ?? ''}', style: TextStyle(fontSize: 12, color: kMuted)),
                              ]),
                            ),
                            if ((i['thumbnail'] ?? '').toString().isNotEmpty) ...[const SizedBox(width: 10), _thumb(i['thumbnail'] as String?, w: 84, h: 84)],
                          ]),
                        ),
                ),
              ),
          ]);
        },
      );

  Widget _links(String kind, IconData icon) => AsyncView<List<Map<String, dynamic>>>(
        key: ValueKey('links$kind'),
        load: () async => ((await Api.instance.get('/student/reading-links', query: {'kind': kind}))['data'] as List).cast<Map<String, dynamic>>(),
        builder: (context, items) {
          // the student's own language first, then the rest
          final mine = Session.instance.lang;
          final sorted = [...items]..sort((a, b) => (a['language'] == mine ? 0 : 1).compareTo(b['language'] == mine ? 0 : 1));
          if (sorted.isEmpty) return PageList(children: [const SizedBox(height: 60), EmptyNote(tr('caEmpty'))]);
          return PageList(children: [
            for (final l in sorted)
              Card(
                margin: const EdgeInsets.only(bottom: 8),
                child: ListTile(
                  leading: Container(
                    width: 42,
                    height: 42,
                    decoration: BoxDecoration(color: kOrange.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(12)),
                    child: Icon(icon, color: kOrange),
                  ),
                  title: Text('${l['title']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                  subtitle: Text([_langName('${l['language']}'), if ((l['description'] ?? '').toString().isNotEmpty) '${l['description']}'].join(' · ')),
                  trailing: Icon(Icons.chevron_right, color: kMuted),
                  onTap: () => _open('${l['title']}', '${l['url']}'),
                ),
              ),
          ]);
        },
      );

  @override
  Widget build(BuildContext context) => DefaultTabController(
        length: 4,
        child: Scaffold(
          appBar: BrandAppBar(title: tr('currentAffairs')),
          body: Column(children: [
            Material(
              color: kSurface,
              child: TabBar(
                isScrollable: true,
                tabAlignment: TabAlignment.start,
                labelColor: kOrange,
                indicatorColor: kOrange,
                unselectedLabelColor: kMuted,
                labelStyle: const TextStyle(fontWeight: FontWeight.w700),
                tabs: [Tab(text: tr('caVideos')), Tab(text: tr('caNews')), Tab(text: tr('caNewspapers')), Tab(text: tr('caBooks'))],
              ),
            ),
            Expanded(
              child: TabBarView(children: [
                Column(children: [_chips(), Expanded(child: _items('video'))]),
                Column(children: [_chips(), Expanded(child: _items('news'))]),
                _links('newspaper', Icons.newspaper),
                _links('book', Icons.menu_book),
              ]),
            ),
          ]),
        ),
      );
}
