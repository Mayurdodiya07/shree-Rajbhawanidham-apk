import 'dart:async';

import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/prefs.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/ui_kit.dart';
import 'assignments_screen.dart';
import 'calendar_screen.dart';
import 'notes_screen.dart';
import 'notice_detail_screen.dart';
import 'study_screen.dart' show openMaterial;

/// One search over everything the student may open: subjects, topics, study material, notes, tests, notices,
/// events and assignments. The server only returns content of the student's own batch.
class SearchScreen extends StatefulWidget {
  const SearchScreen({super.key});

  @override
  State<SearchScreen> createState() => _SearchScreenState();
}

const _groups = ['subjects', 'topics', 'materials', 'notes', 'tests', 'notices', 'events', 'assignments'];
const _icons = {
  'subjects': Icons.menu_book_rounded,
  'topics': Icons.account_tree_rounded,
  'materials': Icons.description_rounded,
  'notes': Icons.sticky_note_2_rounded,
  'tests': Icons.quiz_rounded,
  'notices': Icons.campaign_rounded,
  'events': Icons.event_rounded,
  'assignments': Icons.assignment_rounded,
};

class _SearchScreenState extends State<SearchScreen> {
  final _c = TextEditingController();
  Timer? _debounce;
  String _type = '';
  Map<String, dynamic>? _res;
  bool _busy = false;
  String? _error;
  int _seq = 0;

  @override
  void dispose() {
    _debounce?.cancel();
    _c.dispose();
    super.dispose();
  }

  void _changed(String v) {
    _debounce?.cancel();
    if (v.trim().length < 2) {
      setState(() => _res = null);
      return;
    }
    _debounce = Timer(const Duration(milliseconds: 350), _run);
  }

  Future<void> _run() async {
    final q = _c.text.trim();
    if (q.length < 2) return;
    final mySeq = ++_seq;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final r = await Api.instance.get('/student/search', query: {'q': q, if (_type.isNotEmpty) 'type': _type});
      if (mySeq != _seq || !mounted) return; // an older request finished after a newer one
      setState(() => _res = (r['data'] as Map).cast<String, dynamic>());
    } on ApiException catch (e) {
      if (mySeq == _seq && mounted) setState(() => _error = e.message);
    } finally {
      if (mySeq == _seq && mounted) setState(() => _busy = false);
    }
  }

  void _commit() => AppPrefs.instance.addSearch(_c.text);

  void _goTab(int tab) {
    _commit();
    Navigator.of(context).popUntil((r) => r.isFirst);
    Session.instance.tabRequest.value = tab;
  }

  void _openRow(String group, Map<String, dynamic> x) {
    _commit();
    switch (group) {
      case 'subjects' || 'topics':
        _goTab(3);
      case 'materials':
        openMaterial(context, x);
      case 'notes':
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => NotesScreen(openId: '${x['clientId'] ?? x['_id']}')));
      case 'tests':
        _goTab(2);
      case 'notices':
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => NoticeDetailScreen(notice: x)));
      case 'events':
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => const CalendarScreen()));
      case 'assignments':
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => AssignmentsScreen(openId: '${x['_id']}')));
    }
  }

  String _title(String g, Map<String, dynamic> x) => switch (g) {
        'subjects' || 'topics' => loc(x['name']),
        'notes' => '${x['title']}'.trim().isEmpty ? tr('untitled') : '${x['title']}',
        'assignments' => '${x['title']}',
        _ => loc(x['title']),
      };

  String _sub(String g, Map<String, dynamic> x) => switch (g) {
        'topics' => x['subject'] is Map ? loc((x['subject'] as Map)['name']) : '',
        'materials' => [tr('type_${x['type'] ?? 'pdf'}'), if (x['subject'] is Map) loc((x['subject'] as Map)['name'])].join(' · '),
        'notes' => '${x['snippet'] ?? ''}',
        'tests' => x['scheduledAt'] != null ? fmtDateTime(x['scheduledAt']) : tr('type_${x['type'] ?? ''}'),
        'notices' => fmtDate(x['publishAt']),
        'events' => fmtDateTime(x['startAt']),
        'assignments' => '${tr('asgDue')}: ${fmtDateTime(x['dueAt'])}',
        _ => '',
      };

  @override
  Widget build(BuildContext context) {
    final res = _res;
    final total = res == null ? 0 : _groups.fold<int>(0, (a, g) => a + ((res[g] as List?)?.length ?? 0));
    return Scaffold(
      appBar: AppBar(
        titleSpacing: 0,
        title: TextField(
          controller: _c,
          autofocus: true,
          onChanged: _changed,
          onSubmitted: (_) {
            _commit();
            _run();
          },
          textInputAction: TextInputAction.search,
          style: const TextStyle(color: Colors.white, fontSize: 17),
          cursorColor: Colors.white,
          decoration: InputDecoration(
            hintText: tr('searchEverything'),
            hintStyle: const TextStyle(color: Colors.white70),
            border: InputBorder.none,
            enabledBorder: InputBorder.none,
            focusedBorder: InputBorder.none,
            filled: false,
          ),
        ),
        actions: [if (_c.text.isNotEmpty) IconButton(onPressed: () => setState(() {
              _c.clear();
              _res = null;
            }), icon: const Icon(Icons.close))],
      ),
      body: ListView(padding: const EdgeInsets.fromLTRB(kGap, 12, kGap, 32), children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Row(children: [
            for (final g in ['', ..._groups])
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(g.isEmpty ? tr('all') : tr('search_$g')),
                  selected: _type == g,
                  onSelected: (_) {
                    setState(() => _type = g);
                    _run();
                  },
                ),
              ),
          ]),
        ),
        if (_busy) const Padding(padding: EdgeInsets.only(top: 8), child: LinearProgressIndicator(minHeight: 2)),
        if (res == null) ...[
          ListenableBuilder(
            listenable: AppPrefs.instance,
            builder: (context, _) {
              final h = AppPrefs.instance.searchHistory;
              if (h.isEmpty) return EmptyState(icon: Icons.manage_search_rounded, title: tr('searchHint'));
              return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                AppSectionHeader(title: tr('recentSearches'), icon: Icons.history_rounded, actionLabel: tr('clear'), onAction: AppPrefs.instance.clearSearch),
                Wrap(spacing: 8, runSpacing: 8, children: [
                  for (final q in h)
                    ActionChip(
                      avatar: const Icon(Icons.history_rounded, size: 16),
                      label: Text(q),
                      onPressed: () {
                        _c.text = q;
                        _c.selection = TextSelection.collapsed(offset: q.length);
                        _run();
                      },
                    ),
                ]),
              ]);
            },
          ),
        ] else if (_error != null)
          EmptyState(icon: Icons.cloud_off_rounded, title: _error!, actionLabel: tr('tryAgain'), onAction: _run)
        else if (total == 0)
          EmptyState(icon: Icons.search_off_rounded, title: tr('noResultsFor', {'q': _c.text.trim()}))
        else
          for (final g in _groups)
            if ((res[g] as List?)?.isNotEmpty == true) ...[
              AppSectionHeader(title: '${tr('search_$g')} (${(res[g] as List).length})', icon: _icons[g], padding: const EdgeInsets.fromLTRB(2, 16, 0, 6)),
              for (final x in (res[g] as List).cast<Map<String, dynamic>>())
                Card(
                  margin: const EdgeInsets.only(bottom: 6),
                  child: ListTile(
                    leading: Icon(_icons[g], color: kOrange),
                    title: Text(_title(g, x), maxLines: 2, overflow: TextOverflow.ellipsis),
                    subtitle: _sub(g, x).isEmpty ? null : Text(_sub(g, x), maxLines: 1, overflow: TextOverflow.ellipsis),
                    trailing: const Icon(Icons.chevron_right_rounded),
                    onTap: () => _openRow(g, x),
                  ),
                ),
            ],
      ]),
    );
  }
}
