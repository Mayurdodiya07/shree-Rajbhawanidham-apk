import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/downloads.dart';
import '../core/i18n.dart';
import '../core/format.dart';
import '../core/theme.dart';
import '../screens/offline_viewer.dart';

/// Whether a study item can be saved for offline use (admin allowed it, and the file is on our own server).
bool canDownload(Map<String, dynamic> m) => m['allowDownload'] == true && '${m['url'] ?? ''}'.startsWith('/uploads/');

/// Small download control for a study item: download -> progress (tap to cancel) -> saved (tap to open offline).
class DownloadButton extends StatefulWidget {
  const DownloadButton({super.key, required this.item});
  final Map<String, dynamic> item;

  @override
  State<DownloadButton> createState() => _DownloadButtonState();
}

class _DownloadButtonState extends State<DownloadButton> {
  bool _saved = false;
  String get _id => '${widget.item['_id']}';

  @override
  void initState() {
    super.initState();
    _check();
    DownloadManager.instance.addListener(_check);
  }

  @override
  void dispose() {
    DownloadManager.instance.removeListener(_check);
    super.dispose();
  }

  Future<void> _check() async {
    final has = await DownloadManager.instance.has(_id);
    if (mounted && has != _saved) setState(() => _saved = has);
  }

  Future<void> _start() async {
    final messenger = ScaffoldMessenger.of(context);
    try {
      await DownloadManager.instance.download(widget.item, title: loc(widget.item['title']));
      messenger.showSnackBar(SnackBar(content: Text(tr('dlSaved'))));
    } on ApiException catch (e) {
      if (e.message != 'Download cancelled.') messenger.showSnackBar(SnackBar(content: Text('${tr('dlFailed')}: ${e.message}')));
    } catch (_) {
      messenger.showSnackBar(SnackBar(content: Text(tr('dlFailed'))));
    }
    _check();
  }

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<Map<String, double>>(
      valueListenable: DownloadManager.instance.progress,
      builder: (context, map, _) {
        if (map.containsKey(_id)) {
          final p = map[_id] ?? 0;
          return IconButton(
            tooltip: tr('dlCancel'),
            onPressed: () => DownloadManager.instance.cancel(_id),
            icon: Stack(alignment: Alignment.center, children: [
              SizedBox(width: 24, height: 24, child: CircularProgressIndicator(value: p > 0 ? p : null, strokeWidth: 2.5, color: kOrange)),
              Icon(Icons.close, size: 12, color: kMuted),
            ]),
          );
        }
        if (_saved) {
          return IconButton(
            tooltip: tr('dlDownloaded'),
            onPressed: () async {
              final e = await DownloadManager.instance.find(_id);
              if (e != null && context.mounted) openOffline(context, e);
            },
            icon: const Icon(Icons.download_done_rounded, color: Color(0xFF059669)),
          );
        }
        return IconButton(tooltip: tr('dlDownload'), onPressed: _start, icon: Icon(Icons.download_rounded, color: kMuted));
      },
    );
  }
}

String resolveThumb(Map<String, dynamic> e) => resolveUrl(e['thumbnail'] as String?);
