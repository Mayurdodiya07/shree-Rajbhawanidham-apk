import 'dart:typed_data';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';

bool _isPdf(Map<String, dynamic> f) => '${f['mime']}'.contains('pdf') || '${f['name']}'.toLowerCase().endsWith('.pdf');
bool _isImage(Map<String, dynamic> f) => '${f['mime']}'.startsWith('image/') || RegExp(r'\.(png|jpe?g|webp|gif)$', caseSensitive: false).hasMatch('${f['name']}');

/// "Hard copy" panel of an original-paper test: Download / Print buttons for the question paper, answer key and
/// solutions. The server decides (on its own clock) what is allowed - nothing before the scheduled end time, and only
/// the parts the admin switched on. [light] = the small `downloads` flags from the test list / result.
class HardCopyPanel extends StatefulWidget {
  const HardCopyPanel({super.key, required this.testId, required this.light});
  final String testId;
  final Map<String, dynamic> light; // {configured, available, availableAt}

  @override
  State<HardCopyPanel> createState() => _HardCopyPanelState();
}

class _HardCopyPanelState extends State<HardCopyPanel> {
  Map<String, dynamic>? _rights;
  String? _error;
  String? _busy; // key of the button that is working

  bool get _available => widget.light['available'] == true;

  @override
  void initState() {
    super.initState();
    if (_available) _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final r = (await Api.instance.get('/student/tests/${widget.testId}/downloads'))['data'] as Map<String, dynamic>;
      if (mounted) setState(() => _rights = r);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  List<Map<String, dynamic>> _files(String k) => ((_rights?[k] as List?) ?? const []).map((e) => (e as Map).cast<String, dynamic>()).toList();

  Future<Uint8List> _bytes(String group, int index, String purpose) =>
      Api.instance.getBytes('/student/tests/${widget.testId}/download/$group/$index?purpose=$purpose');

  void _snack(String msg) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));
  }

  /// Saves the original file where the student chooses (Android "Save as" - Downloads by default). No storage permission needed.
  Future<void> _download(String group, Map<String, dynamic> f) async {
    final key = 'dl-$group-${f['index']}';
    setState(() => _busy = key);
    try {
      final bytes = await _bytes(group, f['index'] as int, 'download');
      final saved = await FilePicker.saveFile(fileName: '${f['name']}', bytes: bytes, mimeType: '${f['mime'] ?? 'application/octet-stream'}', dialogTitle: tr('hcSaveAs'));
      if (saved != null) _snack(tr('hcSaved', {'f': '${f['name']}'}));
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (_) {
      _snack(tr('hcFailed'));
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  /// Opens the standard Android print screen with the original paper. Page photos are put into one PDF (one per page).
  Future<void> _print() async {
    final files = _files('paper');
    setState(() => _busy = 'print');
    try {
      final images = files.every(_isImage);
      if (images) {
        final doc = pw.Document();
        for (final f in files) {
          final img = pw.MemoryImage(await _bytes('paper', f['index'] as int, 'print'));
          doc.addPage(pw.Page(pageFormat: PdfPageFormat.a4, margin: const pw.EdgeInsets.all(16), build: (_) => pw.Center(child: pw.Image(img, fit: pw.BoxFit.contain))));
        }
        await Printing.layoutPdf(name: tr('questionPaper'), onLayout: (_) async => doc.save());
      } else {
        // PDFs are printed exactly as uploaded, one job per file
        for (final f in files.where(_isPdf)) {
          final bytes = await _bytes('paper', f['index'] as int, 'print');
          await Printing.layoutPdf(name: '${f['name']}', onLayout: (_) async => bytes);
        }
        if (!files.any(_isPdf)) _snack(tr('hcCannotPrint'));
      }
    } on ApiException catch (e) {
      _snack(e.message);
    } catch (_) {
      _snack(tr('hcFailed'));
    } finally {
      if (mounted) setState(() => _busy = null);
    }
  }

  Widget _btn(String key, IconData icon, String label, VoidCallback onTap) => OutlinedButton.icon(
        onPressed: _busy == null ? onTap : null,
        icon: _busy == key ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2, color: kBrand)) : Icon(icon, size: 18),
        label: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis),
      );

  @override
  Widget build(BuildContext context) {
    if (widget.light['configured'] != true) return const SizedBox.shrink();
    final title = Row(children: [
      const Icon(Icons.print_rounded, color: kOrange, size: 20),
      const SizedBox(width: 8),
      Expanded(child: Text(tr('hcTitle'), style: TextStyle(fontWeight: FontWeight.w900, color: kInk))),
    ]);
    Widget card(List<Widget> children) => Card(child: Padding(padding: const EdgeInsets.all(14), child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [title, const SizedBox(height: 10), ...children])));

    if (!_available) {
      final at = parseDate(widget.light['availableAt']);
      return card([Text(at == null ? tr('hcNotAvailable') : tr('hcAfter', {'t': fmtDateTime(at)}), style: TextStyle(color: kMuted, height: 1.4))]);
    }
    if (_error != null) {
      return card([
        Text(_error!, style: TextStyle(color: kMuted)),
        TextButton.icon(onPressed: _load, icon: const Icon(Icons.refresh), label: Text(tr('tryAgain'))),
      ]);
    }
    final r = _rights;
    if (r == null) return card([const Center(child: Padding(padding: EdgeInsets.all(8), child: CircularProgressIndicator(color: kBrand)))]);
    final paper = _files('paper');
    final many = paper.length > 1;
    return card([
      Wrap(spacing: 8, runSpacing: 8, children: [
        if (r['paperDownload'] == true)
          for (final f in paper) _btn('dl-paper-${f['index']}', Icons.download_rounded, many ? '${tr('hcDownloadPaper')} ${(f['index'] as int) + 1}' : tr('hcDownloadPaper'), () => _download('paper', f)),
        if (r['paperPrint'] == true && paper.isNotEmpty) _btn('print', Icons.print_rounded, tr('hcPrintPaper'), _print),
        if (r['keyDownload'] == true)
          for (final f in _files('key')) _btn('dl-key-${f['index']}', Icons.key_rounded, tr('hcDownloadKey'), () => _download('key', f)),
        if (r['solutionDownload'] == true)
          for (final f in _files('solution')) _btn('dl-solution-${f['index']}', Icons.menu_book_rounded, tr('hcDownloadSolution'), () => _download('solution', f)),
      ]),
    ]);
  }
}

/// Bottom sheet with the hard-copy panel (used from the test list for students who did not take the test)
Future<void> showHardCopySheet(BuildContext context, {required String testId, required Map<String, dynamic> light, required String title}) => showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (ctx) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(12, 0, 12, 16),
          child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
            Padding(padding: const EdgeInsets.fromLTRB(6, 0, 6, 8), child: Text(title, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800))),
            HardCopyPanel(testId: testId, light: light),
          ]),
        ),
      ),
    );
