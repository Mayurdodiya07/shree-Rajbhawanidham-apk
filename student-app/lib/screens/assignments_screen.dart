import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';

const _stateColor = {
  'pending': Color(0xFF2563EB),
  'missing': Color(0xFFDC2626),
  'submitted': Color(0xFF7C3AED),
  'evaluated': Color(0xFF059669),
  'returned': Color(0xFFD97706),
};

Future<void> _openFile(BuildContext context, String? url) async {
  final ok = url != null && await launchUrl(Uri.parse(resolveUrl(url)), mode: LaunchMode.externalApplication);
  if (!ok && context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('cannotOpenFile'))));
}

/// Assignments given to the student's batch (or to the student): list -> detail -> submit.
class AssignmentsScreen extends StatefulWidget {
  const AssignmentsScreen({super.key, this.openId});

  /// opened from a push notification: go straight to this assignment
  final String? openId;

  @override
  State<AssignmentsScreen> createState() => _AssignmentsScreenState();
}

class _AssignmentsScreenState extends State<AssignmentsScreen> {
  int _reload = 0;

  @override
  void initState() {
    super.initState();
    if (widget.openId != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _open(widget.openId!));
    }
  }

  Future<void> _open(String id) async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => AssignmentDetail(id: id)));
    if (mounted) setState(() => _reload++);
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('assignments')),
        body: AsyncView<List<Map<String, dynamic>>>(
          key: ValueKey(_reload),
          load: () async => ((await Api.instance.get('/student/assignments'))['data'] as List).cast<Map<String, dynamic>>(),
          builder: (context, list) {
            if (list.isEmpty) return PageList(children: [Padding(padding: const EdgeInsets.symmetric(vertical: 40), child: EmptyNote(tr('asgNone')))]);
            // things to do first, then the rest
            const order = {'returned': 0, 'pending': 1, 'missing': 2, 'submitted': 3, 'evaluated': 4};
            final sorted = [...list]..sort((a, b) => (order[a['state']] ?? 9).compareTo(order[b['state']] ?? 9));
            return PageList(children: [
              for (final a in sorted)
                Card(
                  child: ListTile(
                    onTap: () => _open('${a['_id']}'),
                    title: Text('${a['title']}', style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text([
                      '${tr('asgDue')}: ${fmtDateTime(a['dueAt'])}',
                      if (a['subject'] != null) loc(a['subject']['name']),
                      if (a['state'] == 'evaluated' && a['mySubmission']?['marks'] != null) '${tr('asgMarks')}: ${fmtNum(a['mySubmission']['marks'] as num)} / ${a['maxMarks']}',
                    ].join(' · ')),
                    trailing: _StateChip('${a['state']}'),
                  ),
                ),
            ]);
          },
        ),
      );
}

class _StateChip extends StatelessWidget {
  const _StateChip(this.state);
  final String state;

  @override
  Widget build(BuildContext context) {
    final c = _stateColor[state] ?? kMuted;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(color: c.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(20)),
      child: Text(tr('asg_$state'), style: TextStyle(color: c, fontWeight: FontWeight.w700, fontSize: 12)),
    );
  }
}

class AssignmentDetail extends StatefulWidget {
  const AssignmentDetail({super.key, required this.id});
  final String id;

  @override
  State<AssignmentDetail> createState() => _AssignmentDetailState();
}

class _AssignmentDetailState extends State<AssignmentDetail> {
  final _text = TextEditingController();
  final List<String> _files = [];
  bool _busy = false;
  int _reload = 0;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _pick() async {
    final picked = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: const ['pdf', 'jpg', 'jpeg', 'png', 'webp', 'doc', 'docx']);
    if (picked.isEmpty || !mounted) return;
    final paths = picked.map((f) => f.path).whereType<String>();
    setState(() {
      _files.addAll(paths.where((p) => !_files.contains(p)));
      if (_files.length > 5) {
        _files.removeRange(5, _files.length);
        ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('asgTooMany'))));
      }
    });
  }

  Future<void> _submit() async {
    if (_text.text.trim().isEmpty && _files.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('asgNeedAnswer'))));
      return;
    }
    setState(() => _busy = true);
    try {
      final res = await Api.instance.postMultipart('/student/assignments/${widget.id}/submit', fields: {'text': _text.text.trim()}, files: {'files': List.of(_files)});
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text('${res['message'] ?? tr('asgSubmittedOk')}')));
      setState(() {
        _files.clear();
        _reload++;
      });
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('assignments')),
        body: AsyncView<Map<String, dynamic>>(
          key: ValueKey(_reload),
          load: () async => (await Api.instance.get('/student/assignments/${widget.id}'))['data'] as Map<String, dynamic>,
          builder: (context, a) {
            final sub = a['mySubmission'] as Map<String, dynamic>?;
            final attachments = ((a['attachments'] as List?) ?? []).cast<Map<String, dynamic>>();
            final canSubmit = a['canSubmit'] == true;
            if (sub != null && _text.text.isEmpty && (sub['text'] ?? '').toString().isNotEmpty && canSubmit) _text.text = '${sub['text']}';
            return PageList(children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [Expanded(child: Text('${a['title']}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800))), _StateChip('${a['state']}')]),
                    const SizedBox(height: 8),
                    Text('${tr('asgDue')}: ${fmtDateTime(a['dueAt'])} · ${tr('asgMaxMarks')}: ${a['maxMarks']}', style: TextStyle(color: kMuted)),
                    Text(a['allowLate'] == true ? tr('asgLateOk') : tr('asgNoLate'), style: TextStyle(color: kMuted, fontSize: 12.5)),
                    if (a['createdBy'] != null) Text(tr('asgFrom', {'t': '${a['createdBy']['name']}'}), style: TextStyle(color: kMuted, fontSize: 12.5)),
                    if ((a['description'] ?? '').toString().isNotEmpty) ...[const Divider(height: 24), SelectableText('${a['description']}')],
                  ]),
                ),
              ),
              if (attachments.isNotEmpty) ...[
                SectionTitle(tr('asgAttachments')),
                for (final f in attachments)
                  Card(child: ListTile(leading: const Icon(Icons.attach_file, color: kOrange), title: Text('${f['name'] ?? tr('open')}'), onTap: () => _openFile(context, f['url'] as String?))),
              ],
              if (sub != null) ...[
                SectionTitle(tr('asgYourAnswer')),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(14),
                    child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(tr('asgSubmittedOn', {'d': fmtDateTime(sub['submittedAt'])}) + (sub['late'] == true ? ' · ${tr('asgLate')}' : ''), style: TextStyle(color: kMuted, fontSize: 12.5)),
                      if ((sub['text'] ?? '').toString().isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('${sub['text']}')),
                      for (final f in ((sub['files'] as List?) ?? []).cast<Map<String, dynamic>>())
                        TextButton.icon(onPressed: () => _openFile(context, f['url'] as String?), icon: const Icon(Icons.description_outlined), label: Text('${f['name'] ?? tr('open')}')),
                      if (sub['status'] == 'evaluated' && sub['marks'] != null) ...[
                        const Divider(height: 22),
                        Text('${tr('asgMarks')}: ${fmtNum(sub['marks'] as num)} / ${a['maxMarks']}', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Color(0xFF059669))),
                      ],
                      if ((sub['feedback'] ?? '').toString().isNotEmpty) ...[
                        const SizedBox(height: 8),
                        Text(tr('asgFeedback'), style: const TextStyle(fontWeight: FontWeight.w700)),
                        Text('${sub['feedback']}'),
                      ],
                    ]),
                  ),
                ),
              ],
              if (canSubmit) ...[
                SectionTitle(sub == null ? tr('asgSubmit') : tr('asgResubmit')),
                TextField(controller: _text, minLines: 3, maxLines: 10, decoration: InputDecoration(hintText: tr('asgWrite'), border: const OutlineInputBorder())),
                const SizedBox(height: 10),
                for (final p in _files)
                  ListTile(
                    dense: true,
                    leading: const Icon(Icons.insert_drive_file_outlined),
                    title: Text(p.split(RegExp(r'[\\/]')).last, maxLines: 1, overflow: TextOverflow.ellipsis),
                    trailing: IconButton(icon: const Icon(Icons.close), onPressed: () => setState(() => _files.remove(p))),
                  ),
                OutlinedButton.icon(onPressed: _busy ? null : _pick, icon: const Icon(Icons.attach_file), label: Text(tr('asgAttach'))),
                Padding(padding: const EdgeInsets.only(top: 4, bottom: 12), child: Text(tr('asgAttachHint'), style: TextStyle(fontSize: 12, color: kMuted))),
                FilledButton.icon(
                  onPressed: _busy ? null : _submit,
                  icon: _busy ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.send),
                  label: Text(sub == null ? tr('asgSubmit') : tr('asgResubmit')),
                ),
              ] else if (a['status'] == 'closed')
                Padding(padding: const EdgeInsets.only(top: 12), child: EmptyNote(tr('asgClosed'))),
            ]);
          },
        ),
      );
}
