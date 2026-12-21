import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:pdfx/pdfx.dart';
import 'package:printing/printing.dart';
import 'package:share_plus/share_plus.dart';

import '../core/api.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';

/// A fee receipt (PDF made by the server for a verified payment): view, share or print / save it.
class ReceiptViewer extends StatefulWidget {
  const ReceiptViewer({super.key, required this.feeId, required this.paymentId, required this.receiptNo});
  final String feeId;
  final String paymentId;
  final String receiptNo;

  @override
  State<ReceiptViewer> createState() => _ReceiptViewerState();
}

class _ReceiptViewerState extends State<ReceiptViewer> {
  Uint8List? _bytes;
  PdfControllerPinch? _pdf;
  String? _error;

  String get _fileName => 'Receipt-${widget.receiptNo.replaceAll(RegExp(r'[^\w-]+'), '-')}.pdf';

  @override
  void initState() {
    super.initState();
    Api.instance.getBytes('/student/receipts/${widget.feeId}/${widget.paymentId}/pdf').then((b) {
      if (!mounted) return;
      setState(() {
        _bytes = b;
        _pdf = PdfControllerPinch(document: PdfDocument.openData(b));
      });
    }).catchError((Object e) {
      if (mounted) setState(() => _error = e is ApiException ? e.message : tr('cannotOpenFile'));
    });
  }

  @override
  void dispose() {
    _pdf?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: '${tr('receipt')} ${widget.receiptNo}', actions: [
          if (_bytes != null) ...[
            IconButton(
              tooltip: tr('shareReceipt'),
              icon: const Icon(Icons.share),
              onPressed: () => SharePlus.instance.share(ShareParams(files: [XFile.fromData(_bytes!, mimeType: 'application/pdf', name: _fileName)], fileNameOverrides: [_fileName])),
            ),
            IconButton(tooltip: tr('printReceipt'), icon: const Icon(Icons.print), onPressed: () => Printing.layoutPdf(name: _fileName, onLayout: (_) async => _bytes!)),
          ],
        ]),
        body: _error != null
            ? Center(child: Padding(padding: const EdgeInsets.all(24), child: Text(_error!, textAlign: TextAlign.center, style: TextStyle(color: kMuted))))
            : _pdf == null
                ? const Center(child: CircularProgressIndicator())
                : PdfViewPinch(controller: _pdf!),
      );
}
