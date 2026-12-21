import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:pdfx/pdfx.dart';

import '../core/downloads.dart';
import '../core/i18n.dart';
import '../core/screen_protection.dart';
import '../core/theme.dart';
import 'video_player_screen.dart';

bool _isPdf(Map<String, dynamic> e) {
  final mime = '${e['mime'] ?? ''}'.toLowerCase();
  return mime.contains('pdf') || (e['type'] != 'video' && !mime.startsWith('video'));
}

/// Opens a downloaded item inside the app. Videos stream through the in-app decrypting server, PDFs are decrypted in memory.
Future<void> openOffline(BuildContext context, Map<String, dynamic> e) async {
  final nav = Navigator.of(context);
  final messenger = ScaffoldMessenger.of(context);
  try {
    if (_isPdf(e)) {
      final bytes = await DownloadManager.instance.readAll(e);
      await nav.push(MaterialPageRoute(builder: (_) => OfflinePdfScreen(title: '${e['title']}', bytes: bytes)));
    } else {
      final url = await DownloadManager.instance.videoUrl(e);
      await setScreenSecure(true);
      try {
        await nav.push(MaterialPageRoute(builder: (_) => VideoPlayerScreen(id: '${e['id']}', title: '${e['title']}', url: url)));
      } finally {
        DownloadManager.instance.releaseVideo(url);
        await restoreScreenSecure();
      }
    }
  } catch (_) {
    messenger.showSnackBar(SnackBar(content: Text(tr('dlOpenFailed'))));
  }
}

/// PDF viewer for downloaded files. Screenshots / screen recording are blocked while it is open.
class OfflinePdfScreen extends StatefulWidget {
  const OfflinePdfScreen({super.key, required this.title, required this.bytes});
  final String title;
  final Uint8List bytes;

  @override
  State<OfflinePdfScreen> createState() => _OfflinePdfScreenState();
}

class _OfflinePdfScreenState extends State<OfflinePdfScreen> {
  late final PdfControllerPinch _pdf = PdfControllerPinch(document: PdfDocument.openData(widget.bytes));

  @override
  void initState() {
    super.initState();
    setScreenSecure(true);
  }

  @override
  void dispose() {
    _pdf.dispose();
    restoreScreenSecure();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        backgroundColor: kLine,
        appBar: AppBar(
          title: Text(widget.title, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
          actions: [
            PdfPageNumber(
              controller: _pdf,
              builder: (_, state, page, pages) => Padding(
                padding: const EdgeInsets.only(right: 14),
                child: Center(child: Text(state == PdfLoadingState.success ? '$page / ${pages ?? '-'}' : '', style: const TextStyle(fontWeight: FontWeight.w700))),
              ),
            ),
          ],
        ),
        body: PdfViewPinch(
          controller: _pdf,
          builders: PdfViewPinchBuilders<DefaultBuilderOptions>(
            options: const DefaultBuilderOptions(),
            documentLoaderBuilder: (_) => const Center(child: CircularProgressIndicator(color: kBrand)),
            pageLoaderBuilder: (_) => const Center(child: CircularProgressIndicator(color: kBrand)),
            errorBuilder: (_, _) => Center(child: Text(tr('dlOpenFailed'))),
          ),
        ),
      );
}
