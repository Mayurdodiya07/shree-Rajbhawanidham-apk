import 'dart:io';

import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import '../widgets/ui_kit.dart';

/// Ask a teacher: list of my doubts (open / answered / closed), ask a new one with photos, chat until it is solved.
class DoubtsScreen extends StatefulWidget {
  const DoubtsScreen({super.key, this.openId});
  final String? openId;

  @override
  State<DoubtsScreen> createState() => _DoubtsScreenState();
}

class _DoubtsScreenState extends State<DoubtsScreen> {
  String? _tab; // first tab with something in it, chosen when the list loads
  int _reload = 0;

  @override
  void initState() {
    super.initState();
    if (widget.openId != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _open(widget.openId!));
    }
  }

  Future<void> _open(String id) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => DoubtThreadScreen(id: id)));
    if (mounted) setState(() => _reload++);
  }

  Future<void> _ask() async {
    final created = await Navigator.of(context).push<String>(MaterialPageRoute(builder: (_) => const AskDoubtScreen()));
    if (!mounted) return;
    setState(() {
      _reload++;
      _tab = 'open';
    });
    if (created != null) _open(created);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('doubts')),
        floatingActionButton: FloatingActionButton.extended(onPressed: _ask, backgroundColor: kBrand, foregroundColor: Colors.white, icon: const Icon(Icons.add_comment_rounded), label: Text(tr('askDoubt'))),
        body: AsyncView<Map<String, dynamic>>(
          key: ValueKey(_reload),
          load: () => Api.instance.get('/student/doubts'),
          builder: (context, res) {
            final all = (res['data'] as List).cast<Map<String, dynamic>>();
            final counts = {for (final k in ['open', 'answered', 'closed']) k: all.where((d) => d['status'] == k).length};
            final tab = _tab ?? (counts['open']! > 0 ? 'open' : counts['answered']! > 0 ? 'answered' : counts['closed']! > 0 ? 'closed' : 'open');
            final list = all.where((d) => d['status'] == tab).toList();
            return ListView(padding: const EdgeInsets.fromLTRB(kGap, 12, kGap, 96), children: [
              PillTabs<String>(
                options: {'open': tr('doubt_open'), 'answered': tr('doubt_answered'), 'closed': tr('doubt_closed')},
                value: tab,
                counts: counts,
                onChanged: (v) => setState(() => _tab = v),
              ),
              const SizedBox(height: 12),
              if (list.isEmpty)
                EmptyState(
                  icon: Icons.forum_outlined,
                  title: tab == 'open' ? tr('noOpenDoubts') : tr('noDoubtsHere'),
                  message: tab == 'open' ? tr('askDoubtHint') : null,
                  actionLabel: tab == 'open' ? tr('askDoubt') : null,
                  onAction: tab == 'open' ? _ask : null,
                ),
              for (final d in list) _DoubtCard(d: d, onTap: () => _open(d['_id'] as String)),
            ]);
          },
        ),
      );
}

Color doubtColor(String? s) => switch (s) { 'answered' => kSuccess, 'closed' => kMuted, _ => kWarning };

class _DoubtCard extends StatelessWidget {
  const _DoubtCard({required this.d, required this.onTap});
  final Map<String, dynamic> d;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final last = d['lastMessage'] as Map<String, dynamic>?;
    final unread = d['unread'] == true;
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        color: kSurface,
        borderRadius: BorderRadius.circular(kRadius),
        child: InkWell(
          borderRadius: BorderRadius.circular(kRadius),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(borderRadius: BorderRadius.circular(kRadius), border: Border.all(color: unread ? kOrange : kBorder, width: unread ? 1.5 : 1)),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Expanded(child: Text('${d['title']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 15, fontWeight: unread ? FontWeight.w800 : FontWeight.w700, color: kInk))),
                const SizedBox(width: 8),
                StatusPill(tr('doubt_${d['status']}'), color: doubtColor(d['status'] as String?)),
              ]),
              if (last != null) ...[
                const SizedBox(height: 6),
                Text(
                  '${last['role'] == 'student' ? tr('you') : tr('teacher')}: ${(last['text'] as String?)?.isNotEmpty == true ? last['text'] : '📷'}',
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: kMuted, fontSize: 13),
                ),
              ],
              const SizedBox(height: 8),
              Row(children: [
                if (d['subject'] != null) ...[Icon(Icons.menu_book_rounded, size: 14, color: kMuted), const SizedBox(width: 4), Flexible(child: Text(loc((d['subject'] as Map)['name']), overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: kMuted))), const SizedBox(width: 10)],
                Icon(Icons.schedule_rounded, size: 14, color: kMuted),
                const SizedBox(width: 4),
                Text(fmtDateTime(d['lastActivityAt']), style: TextStyle(fontSize: 12, color: kMuted)),
                const Spacer(),
                if (unread) StatusPill(tr('newReply'), color: kOrange, icon: Icons.mark_chat_unread_rounded),
              ]),
            ]),
          ),
        ),
      ),
    );
  }
}

/// New doubt: question title, details, subject, up to 3 photos.
class AskDoubtScreen extends StatefulWidget {
  const AskDoubtScreen({super.key});

  @override
  State<AskDoubtScreen> createState() => _AskDoubtScreenState();
}

class _AskDoubtScreenState extends State<AskDoubtScreen> {
  final _title = TextEditingController();
  final _text = TextEditingController();
  final List<XFile> _photos = [];
  String? _subject;
  List<Map<String, dynamic>> _subjects = [];
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    Api.instance.get('/student/subjects').then((r) {
      if (mounted) setState(() => _subjects = (r['data'] as List).cast<Map<String, dynamic>>());
    }).catchError((_) {});
  }

  @override
  void dispose() {
    _title.dispose();
    _text.dispose();
    super.dispose();
  }

  Future<void> _pick(ImageSource src) async {
    if (_photos.length >= 3) return;
    final x = await ImagePicker().pickImage(source: src, imageQuality: 85, maxWidth: 1800);
    if (x != null && mounted) setState(() => _photos.add(x));
  }

  Future<void> _send() async {
    if (_title.text.trim().isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('writeQuestion'))));
      return;
    }
    setState(() => _busy = true);
    try {
      final res = await Api.instance.postMultipart('/student/doubts', fields: {
        'title': _title.text.trim(),
        'text': _text.text.trim(),
        if (_subject != null) 'subject': _subject!,
      }, files: {
        if (_photos.isNotEmpty) 'files': _photos.map((p) => p.path).toList(),
      });
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('doubtSent'))));
      Navigator.of(context).pop((res['data'] as Map)['_id'] as String);
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _busy = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('askDoubt')),
        body: ListView(padding: const EdgeInsets.all(kGap), children: [
          Text(tr('askDoubtHint'), style: TextStyle(color: kMuted)),
          const SizedBox(height: 14),
          TextField(controller: _title, maxLength: 200, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(labelText: tr('doubtTitle'), hintText: tr('doubtTitleHint'))),
          const SizedBox(height: 6),
          TextField(controller: _text, minLines: 4, maxLines: 10, maxLength: 5000, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(labelText: tr('doubtDetails'), alignLabelWithHint: true)),
          const SizedBox(height: 6),
          DropdownButtonFormField<String?>(
            initialValue: _subject,
            isExpanded: true,
            decoration: InputDecoration(labelText: tr('subjectOptional')),
            items: [
              DropdownMenuItem<String?>(value: null, child: Text(tr('anySubject'))),
              for (final s in _subjects) DropdownMenuItem<String?>(value: s['_id'] as String, child: Text(loc(s['name']), overflow: TextOverflow.ellipsis)),
            ],
            onChanged: (v) => setState(() => _subject = v),
          ),
          const SizedBox(height: 16),
          Text(tr('photosOptional'), style: TextStyle(fontWeight: FontWeight.w700, color: kInk)),
          const SizedBox(height: 8),
          Wrap(spacing: 10, runSpacing: 10, children: [
            for (var i = 0; i < _photos.length; i++)
              Stack(clipBehavior: Clip.none, children: [
                ClipRRect(borderRadius: BorderRadius.circular(12), child: Image(image: FileImageProvider.of(_photos[i].path), width: 88, height: 88, fit: BoxFit.cover)),
                Positioned(right: -6, top: -6, child: InkWell(onTap: () => setState(() => _photos.removeAt(i)), child: const CircleAvatar(radius: 12, backgroundColor: kError, child: Icon(Icons.close, size: 14, color: Colors.white)))),
              ]),
            if (_photos.length < 3) ...[
              _AddPhoto(icon: Icons.photo_camera_rounded, label: tr('camera'), onTap: () => _pick(ImageSource.camera)),
              _AddPhoto(icon: Icons.photo_library_rounded, label: tr('gallery'), onTap: () => _pick(ImageSource.gallery)),
            ],
          ]),
          const SizedBox(height: 24),
          FilledButton.icon(
            onPressed: _busy ? null : _send,
            icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.send_rounded),
            label: Text(tr('sendDoubt')),
          ),
        ]),
      );
}

class _AddPhoto extends StatelessWidget {
  const _AddPhoto({required this.icon, required this.label, required this.onTap});
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(12),
        child: Container(
          width: 88,
          height: 88,
          decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(12), border: Border.all(color: kBorder)),
          child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [Icon(icon, color: kOrange), const SizedBox(height: 4), Text(label, style: TextStyle(fontSize: 12, color: kInk))]),
        ),
      );
}

/// Picked photo (resized for the preview)
class FileImageProvider {
  static ImageProvider of(String path) => ResizeImage(FileImage(File(path)), width: 300);
}

/// Conversation with the teacher; reply with text / photo, mark solved.
class DoubtThreadScreen extends StatefulWidget {
  const DoubtThreadScreen({super.key, required this.id});
  final String id;

  @override
  State<DoubtThreadScreen> createState() => _DoubtThreadScreenState();
}

class _DoubtThreadScreenState extends State<DoubtThreadScreen> {
  final _text = TextEditingController();
  XFile? _photo;
  bool _busy = false;
  int _reload = 0;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _reply() async {
    if (_text.text.trim().isEmpty && _photo == null) return;
    setState(() => _busy = true);
    try {
      await Api.instance.postMultipart('/student/doubts/${widget.id}/reply', fields: {'text': _text.text.trim()}, files: {if (_photo != null) 'files': [_photo!.path]});
      _text.clear();
      _photo = null;
      if (mounted) setState(() => _reload++);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _close() async {
    try {
      await Api.instance.put('/student/doubts/${widget.id}/close');
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('markedSolved'))));
      setState(() => _reload++);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  void _viewImage(String url) => showDialog<void>(
        context: context,
        builder: (_) => Dialog(insetPadding: const EdgeInsets.all(12), child: InteractiveViewer(child: Image.network(resolveUrl(url), errorBuilder: (_, _, _) => const Padding(padding: EdgeInsets.all(40), child: Icon(Icons.broken_image_outlined))))),
      );

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('doubt')),
        body: AsyncView<Map<String, dynamic>>(
          key: ValueKey(_reload),
          load: () => Api.instance.get('/student/doubts/${widget.id}'),
          builder: (context, res) {
            final d = res['data'] as Map<String, dynamic>;
            final msgs = (d['messages'] as List).cast<Map<String, dynamic>>();
            final closed = d['status'] == 'closed';
            return Column(children: [
              Container(
                width: double.infinity,
                padding: const EdgeInsets.fromLTRB(kGap, 12, kGap, 12),
                color: kSurface,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text('${d['title']}', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: kInk)),
                  const SizedBox(height: 6),
                  Wrap(spacing: 8, runSpacing: 6, crossAxisAlignment: WrapCrossAlignment.center, children: [
                    StatusPill(tr('doubt_${d['status']}'), color: doubtColor(d['status'] as String?)),
                    if (d['subject'] != null) StatusPill(loc((d['subject'] as Map)['name']), color: kAccentBlue, icon: Icons.menu_book_rounded),
                    if (d['assignedTo'] != null) Text('${tr('teacher')}: ${(d['assignedTo'] as Map)['name']}', style: TextStyle(fontSize: 12, color: kMuted)),
                  ]),
                ]),
              ),
              Divider(height: 1, color: kBorder),
              Expanded(
                child: ListView.builder(
                  padding: const EdgeInsets.all(kGap),
                  itemCount: msgs.length,
                  itemBuilder: (context, i) {
                    final m = msgs[i];
                    final mine = m['mine'] == true;
                    final files = ((m['files'] as List?) ?? const []).cast<Map<String, dynamic>>();
                    return Align(
                      alignment: mine ? Alignment.centerRight : Alignment.centerLeft,
                      child: Container(
                        constraints: BoxConstraints(maxWidth: MediaQuery.sizeOf(context).width * 0.8),
                        margin: const EdgeInsets.only(bottom: 10),
                        padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
                        decoration: BoxDecoration(
                          color: mine ? kBrand : kSurface,
                          border: mine ? null : Border.all(color: kBorder),
                          borderRadius: BorderRadius.only(topLeft: const Radius.circular(16), topRight: const Radius.circular(16), bottomLeft: Radius.circular(mine ? 16 : 4), bottomRight: Radius.circular(mine ? 4 : 16)),
                        ),
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text('${mine ? tr('you') : ((m['by'] as Map?)?['name'] ?? tr('teacher'))} · ${fmtDateTime(m['at'])}', style: TextStyle(fontSize: 11, fontWeight: FontWeight.w700, color: mine ? Colors.white70 : kMuted)),
                          if ((m['text'] as String?)?.isNotEmpty == true) ...[const SizedBox(height: 3), SelectableText('${m['text']}', style: TextStyle(fontSize: 14.5, height: 1.35, color: mine ? Colors.white : kInk))],
                          for (final f in files)
                            Padding(
                              padding: const EdgeInsets.only(top: 8),
                              child: '${f['mime']}'.startsWith('image/')
                                  ? GestureDetector(
                                      onTap: () => _viewImage('${f['url']}'),
                                      child: ClipRRect(borderRadius: BorderRadius.circular(10), child: Image.network(resolveUrl('${f['url']}'), width: 200, fit: BoxFit.cover, errorBuilder: (_, _, _) => const Icon(Icons.broken_image_outlined))),
                                    )
                                  : Row(mainAxisSize: MainAxisSize.min, children: [Icon(Icons.attach_file, size: 16, color: mine ? Colors.white : kBrandText), const SizedBox(width: 4), Flexible(child: Text('${f['name'] ?? 'file'}', style: TextStyle(color: mine ? Colors.white : kBrandText, decoration: TextDecoration.underline)))]),
                            ),
                        ]),
                      ),
                    );
                  },
                ),
              ),
              if (!closed && d['status'] == 'answered')
                Padding(
                  padding: const EdgeInsets.fromLTRB(kGap, 0, kGap, 6),
                  child: OutlinedButton.icon(onPressed: _close, icon: const Icon(Icons.check_circle_outline_rounded, color: kSuccess), label: Text(tr('markSolved'))),
                ),
              SafeArea(
                top: false,
                child: Container(
                  padding: const EdgeInsets.fromLTRB(8, 6, 8, 8),
                  decoration: BoxDecoration(color: kSurface, border: Border(top: BorderSide(color: kBorder))),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    if (closed) Padding(padding: const EdgeInsets.all(6), child: Text(tr('closedReplyReopens'), style: TextStyle(color: kMuted, fontSize: 12))),
                    if (_photo != null)
                      ListTile(
                        dense: true,
                        leading: ClipRRect(borderRadius: BorderRadius.circular(6), child: Image(image: FileImageProvider.of(_photo!.path), width: 40, height: 40, fit: BoxFit.cover)),
                        title: Text(tr('photoAttached')),
                        trailing: IconButton(icon: const Icon(Icons.close), onPressed: () => setState(() => _photo = null)),
                      ),
                    Row(children: [
                      IconButton(
                        tooltip: tr('attachPhoto'),
                        onPressed: _busy
                            ? null
                            : () async {
                                final x = await ImagePicker().pickImage(source: ImageSource.gallery, imageQuality: 85, maxWidth: 1800);
                                if (x != null && mounted) setState(() => _photo = x);
                              },
                        icon: Icon(Icons.add_photo_alternate_outlined, color: kBrandText),
                      ),
                      Expanded(child: TextField(controller: _text, minLines: 1, maxLines: 4, textCapitalization: TextCapitalization.sentences, decoration: InputDecoration(hintText: tr('writeReply'), isDense: true))),
                      const SizedBox(width: 6),
                      IconButton.filled(style: IconButton.styleFrom(backgroundColor: kBrand), onPressed: _busy ? null : _reply, icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.send_rounded, color: Colors.white)),
                    ]),
                  ]),
                ),
              ),
            ]);
          },
        ),
      );
}
