import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/notes_store.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';
import '../widgets/ui_kit.dart';

/// Personal notes: write in any language, organise by subject / topic, star important ones, bookmark, search.
/// Saved on the phone first (works offline) and synced with the server when online.
class NotesScreen extends StatefulWidget {
  const NotesScreen({super.key, this.openId});
  final String? openId;

  @override
  State<NotesScreen> createState() => _NotesScreenState();
}

class _NotesScreenState extends State<NotesScreen> {
  final _q = TextEditingController();
  String _filter = 'all'; // all | important | bookmarked | recent
  String? _subject;
  List<Map<String, dynamic>> _subjects = [];

  @override
  void initState() {
    super.initState();
    NotesStore.instance.load().then((_) {
      NotesStore.instance.sync();
      if (widget.openId != null && mounted) {
        final n = NotesStore.instance.byId(widget.openId!) ?? NotesStore.instance.notes.cast<Map<String, dynamic>?>().firstWhere((x) => x!['serverId'] == widget.openId, orElse: () => null);
        if (n != null) _open(n);
      }
    });
    Api.instance.get('/student/subjects').then((r) {
      if (mounted) setState(() => _subjects = (r['data'] as List).cast<Map<String, dynamic>>());
    }).catchError((_) {});
  }

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  void _open([Map<String, dynamic>? n]) => Navigator.of(context).push(MaterialPageRoute(builder: (_) => NoteEditor(note: n, subjects: _subjects)));

  List<Map<String, dynamic>> _visible(List<Map<String, dynamic>> all) {
    final q = _q.text.trim().toLowerCase();
    var list = all.where((n) {
      if (_filter == 'important' && n['important'] != true) return false;
      if (_filter == 'bookmarked' && n['bookmarked'] != true) return false;
      if (_subject != null && (n['subject'] as Map?)?['_id'] != _subject) return false;
      if (q.isEmpty) return true;
      return '${n['title']} ${n['body']} ${loc((n['subject'] as Map?)?['name'])} ${loc((n['topic'] as Map?)?['name'])}'.toLowerCase().contains(q);
    }).toList();
    if (_filter == 'recent') list = list.take(10).toList();
    return list;
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('myNotes'), actions: [
          ListenableBuilder(
            listenable: NotesStore.instance,
            builder: (context, _) {
              final s = NotesStore.instance;
              return IconButton(
                tooltip: s.unsynced > 0 ? tr('notesUnsynced', {'n': '${s.unsynced}'}) : tr('notesSynced'),
                onPressed: s.syncing ? null : s.sync,
                icon: s.syncing ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : Icon(s.unsynced > 0 ? Icons.cloud_upload_outlined : Icons.cloud_done_outlined),
              );
            },
          ),
        ]),
        floatingActionButton: FloatingActionButton.extended(onPressed: () => _open(), backgroundColor: kBrand, foregroundColor: Colors.white, icon: const Icon(Icons.edit_note_rounded), label: Text(tr('newNote'))),
        body: ListenableBuilder(
          listenable: NotesStore.instance,
          builder: (context, _) {
            final all = NotesStore.instance.notes;
            final list = _visible(all);
            final usedSubjects = {for (final n in all) if (n['subject'] != null) (n['subject'] as Map)['_id']: n['subject']};
            return RefreshIndicator(
              onRefresh: NotesStore.instance.sync,
              child: ListView(padding: const EdgeInsets.fromLTRB(kGap, 12, kGap, 96), children: [
                TextField(controller: _q, onChanged: (_) => setState(() {}), decoration: InputDecoration(hintText: tr('searchNotes'), prefixIcon: const Icon(Icons.search_rounded), isDense: true, suffixIcon: _q.text.isEmpty ? null : IconButton(icon: const Icon(Icons.close), onPressed: () => setState(_q.clear)))),
                const SizedBox(height: 10),
                SingleChildScrollView(
                  scrollDirection: Axis.horizontal,
                  child: Row(children: [
                    for (final f in ['all', 'recent', 'important', 'bookmarked'])
                      Padding(padding: const EdgeInsets.only(right: 8), child: ChoiceChip(label: Text(tr('notes_$f')), selected: _filter == f, onSelected: (_) => setState(() => _filter = f))),
                    for (final e in usedSubjects.entries)
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: FilterChip(label: Text(loc((e.value as Map)['name'])), selected: _subject == e.key, onSelected: (v) => setState(() => _subject = v ? e.key as String : null)),
                      ),
                  ]),
                ),
                if (NotesStore.instance.lastError != null) Padding(padding: const EdgeInsets.only(top: 8), child: StatusPill(NotesStore.instance.lastError!, color: kError, icon: Icons.error_outline)),
                const SizedBox(height: 8),
                if (all.isEmpty)
                  EmptyState(icon: Icons.sticky_note_2_outlined, title: tr('noNotes'), message: tr('noNotesHint'), actionLabel: tr('newNote'), onAction: () => _open())
                else if (list.isEmpty)
                  EmptyState(icon: Icons.search_off_rounded, title: tr('noMatches')),
                for (final n in list) _NoteCard(n: n, onTap: () => _open(n)),
              ]),
            );
          },
        ),
      );
}

class _NoteCard extends StatelessWidget {
  const _NoteCard({required this.n, required this.onTap});
  final Map<String, dynamic> n;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final title = '${n['title'] ?? ''}'.trim();
    final body = '${n['body'] ?? ''}'.trim();
    return Padding(
      padding: const EdgeInsets.only(top: 10),
      child: Material(
        color: n['important'] == true ? kTintAmber : kSurface,
        borderRadius: BorderRadius.circular(kRadius),
        child: InkWell(
          borderRadius: BorderRadius.circular(kRadius),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(kRadius), border: Border.all(color: kBorder)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                Expanded(child: Text(title.isEmpty ? tr('untitled') : title, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: kInk))),
                if (n['important'] == true) const Icon(Icons.star_rounded, color: kWarning, size: 20),
                if (n['bookmarked'] == true) const Icon(Icons.bookmark_rounded, color: kOrange, size: 20),
                if (n['dirty'] == true) Padding(padding: const EdgeInsets.only(left: 4), child: Icon(Icons.cloud_upload_outlined, size: 16, color: kMuted)),
              ]),
              if (body.isNotEmpty) ...[const SizedBox(height: 4), Text(body, maxLines: 3, overflow: TextOverflow.ellipsis, style: TextStyle(color: kMuted, height: 1.35))],
              const SizedBox(height: 8),
              Wrap(spacing: 8, runSpacing: 4, crossAxisAlignment: WrapCrossAlignment.center, children: [
                if (n['subject'] != null) StatusPill(loc((n['subject'] as Map)['name']), color: kAccentBlue, icon: Icons.menu_book_rounded),
                if (n['topic'] != null) StatusPill(loc((n['topic'] as Map)['name']), color: kAccentTeal),
                Text(fmtDateTime(n['updatedAt']), style: TextStyle(fontSize: 11.5, color: kMuted)),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}

class NoteEditor extends StatefulWidget {
  const NoteEditor({super.key, this.note, required this.subjects});
  final Map<String, dynamic>? note;
  final List<Map<String, dynamic>> subjects;

  @override
  State<NoteEditor> createState() => _NoteEditorState();
}

class _NoteEditorState extends State<NoteEditor> {
  late final _title = TextEditingController(text: '${widget.note?['title'] ?? ''}');
  late final _body = TextEditingController(text: '${widget.note?['body'] ?? ''}');
  late Map<String, dynamic>? _subject = (widget.note?['subject'] as Map?)?.cast<String, dynamic>();
  late bool _important = widget.note?['important'] == true;
  late bool _bookmarked = widget.note?['bookmarked'] == true;
  bool _changed = false;

  @override
  void dispose() {
    _title.dispose();
    _body.dispose();
    super.dispose();
  }

  Future<void> _save({bool pop = true}) async {
    if (_title.text.trim().isEmpty && _body.text.trim().isEmpty) {
      if (pop && mounted) Navigator.pop(context);
      return;
    }
    await NotesStore.instance.save(id: widget.note?['id'] as String?, title: _title.text, body: _body.text, subject: _subject, topic: widget.note?['topic'] as Map<String, dynamic>?, important: _important, bookmarked: _bookmarked);
    _changed = false;
    if (pop && mounted) Navigator.pop(context);
  }

  Future<void> _delete() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(title: Text(tr('deleteNoteQ')), actions: [
        TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('cancel'))),
        TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('delete'), style: const TextStyle(color: kError))),
      ]),
    );
    if (ok != true) return;
    if (widget.note != null) await NotesStore.instance.remove(widget.note!['id'] as String);
    if (mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) async {
          if (didPop) return;
          if (_changed) {
            await _save();
          } else {
            Navigator.pop(context);
          }
        },
        child: Scaffold(
          appBar: BrandAppBar(title: widget.note == null ? tr('newNote') : tr('editNote'), actions: [
            IconButton(tooltip: tr('important'), onPressed: () => setState(() {
              _important = !_important;
              _changed = true;
            }), icon: Icon(_important ? Icons.star_rounded : Icons.star_border_rounded, color: _important ? const Color(0xFFFFD36B) : Colors.white)),
            IconButton(tooltip: tr('bookmark'), onPressed: () => setState(() {
              _bookmarked = !_bookmarked;
              _changed = true;
            }), icon: Icon(_bookmarked ? Icons.bookmark_rounded : Icons.bookmark_border_rounded)),
            if (widget.note != null) IconButton(tooltip: tr('delete'), onPressed: _delete, icon: const Icon(Icons.delete_outline)),
          ]),
          body: ListView(padding: const EdgeInsets.all(kGap), children: [
            DropdownButtonFormField<String?>(
              initialValue: _subject?['_id'] as String?,
              isExpanded: true,
              decoration: InputDecoration(labelText: tr('subjectOptional'), isDense: true),
              items: [
                DropdownMenuItem<String?>(value: null, child: Text(tr('noSubject'))),
                for (final s in widget.subjects) DropdownMenuItem<String?>(value: s['_id'] as String, child: Text(loc(s['name']), overflow: TextOverflow.ellipsis)),
                if (_subject != null && !widget.subjects.any((s) => s['_id'] == _subject!['_id'])) DropdownMenuItem<String?>(value: _subject!['_id'] as String, child: Text(loc(_subject!['name']))),
              ],
              onChanged: (v) => setState(() {
                _changed = true;
                _subject = v == null ? null : (widget.subjects.cast<Map<String, dynamic>?>().firstWhere((s) => s!['_id'] == v, orElse: () => _subject) ?? _subject);
                if (_subject != null) _subject = {'_id': _subject!['_id'], 'name': _subject!['name']};
              }),
            ),
            const SizedBox(height: 10),
            TextField(controller: _title, onChanged: (_) => _changed = true, maxLength: 200, textCapitalization: TextCapitalization.sentences, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: kInk), decoration: InputDecoration(hintText: tr('noteTitle'), border: InputBorder.none, filled: false, counterText: '')),
            TextField(controller: _body, onChanged: (_) => _changed = true, minLines: 12, maxLines: null, keyboardType: TextInputType.multiline, textCapitalization: TextCapitalization.sentences, style: TextStyle(fontSize: 15.5, height: 1.5, color: kInk), decoration: InputDecoration(hintText: tr('noteBody'), border: InputBorder.none, filled: false)),
          ]),
          bottomNavigationBar: SafeArea(child: Padding(padding: const EdgeInsets.fromLTRB(kGap, 4, kGap, 10), child: FilledButton.icon(onPressed: _save, icon: const Icon(Icons.check_rounded), label: Text(tr('save'))))),
        ),
      );
}
