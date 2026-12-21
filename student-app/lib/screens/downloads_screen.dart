import 'package:flutter/material.dart';

import '../core/downloads.dart';
import '../core/cached_image.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';
import '../widgets/download_button.dart';
import 'offline_viewer.dart';

String _size(num bytes) {
  if (bytes >= 1024 * 1024 * 1024) return '${(bytes / (1024 * 1024 * 1024)).toStringAsFixed(1)} GB';
  if (bytes >= 1024 * 1024) return '${(bytes / (1024 * 1024)).toStringAsFixed(1)} MB';
  return '${(bytes / 1024).toStringAsFixed(0)} KB';
}

/// Everything the student saved for offline use. Opens inside the app only; there is no share / export.
class DownloadsScreen extends StatefulWidget {
  const DownloadsScreen({super.key});

  @override
  State<DownloadsScreen> createState() => _DownloadsScreenState();
}

class _DownloadsScreenState extends State<DownloadsScreen> {
  late Future<List<Map<String, dynamic>>> _items = DownloadManager.instance.items();

  void _reload() => setState(() => _items = DownloadManager.instance.items());

  @override
  void initState() {
    super.initState();
    DownloadManager.instance.addListener(_reload);
  }

  @override
  void dispose() {
    DownloadManager.instance.removeListener(_reload);
    super.dispose();
  }

  Future<void> _delete(Map<String, dynamic> e) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('dlDeleteQ')),
        content: Text('${e['title']}'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('cancel'))),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('dlDelete'), style: const TextStyle(color: Colors.red))),
        ],
      ),
    );
    if (ok == true) await DownloadManager.instance.remove('${e['id']}');
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: BrandAppBar(title: tr('downloads')),
      body: FutureBuilder<List<Map<String, dynamic>>>(
        future: _items,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return const Center(child: CircularProgressIndicator(color: kBrand));
          final list = snap.data ?? const [];
          return ListView(
            padding: const EdgeInsets.fromLTRB(16, 10, 16, 24),
            children: [
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(12), border: Border.all(color: kPeachSoft)),
                child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  const Icon(Icons.lock_outline, size: 18, color: kBrand),
                  const SizedBox(width: 10),
                  Expanded(child: Text(tr('dlProtected'), style: TextStyle(fontSize: 12.5, height: 1.4, color: kInk))),
                ]),
              ),
              const SizedBox(height: 10),
              if (list.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 48),
                  child: Column(children: [
                    Icon(Icons.download_for_offline_outlined, size: 54, color: kMuted),
                    const SizedBox(height: 12),
                    Text(tr('dlEmpty'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 6),
                    Text(tr('dlEmptyHint'), textAlign: TextAlign.center, style: TextStyle(color: kMuted)),
                  ]),
                )
              else ...[
                Padding(
                  padding: const EdgeInsets.fromLTRB(2, 4, 2, 8),
                  child: Text(tr('dlStorage', {'s': _size(list.fold<num>(0, (s, e) => s + ((e['size'] as num?) ?? 0)))}), style: TextStyle(color: kMuted, fontSize: 12.5)),
                ),
                for (final e in list)
                  Card(
                    child: ListTile(
                      onTap: () => openOffline(context, e),
                      leading: ClipRRect(
                        borderRadius: BorderRadius.circular(10),
                        child: SizedBox(
                          width: 56,
                          height: 44,
                          child: resolveThumb(e).isNotEmpty
                              ? AppImage(resolveThumb(e), fit: BoxFit.cover, error: _icon(e))
                              : _icon(e),
                        ),
                      ),
                      title: Text('${e['title']}', maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14.5)),
                      subtitle: Text([_size((e['size'] as num?) ?? 0), fmtDate(e['addedAt'])].join(' · '), style: const TextStyle(fontSize: 12)),
                      trailing: IconButton(tooltip: tr('dlDelete'), icon: const Icon(Icons.delete_outline, color: Colors.red), onPressed: () => _delete(e)),
                    ),
                  ),
              ],
            ],
          );
        },
      ),
    );
  }

  Widget _icon(Map<String, dynamic> e) {
    final video = e['type'] == 'video';
    return Container(color: video ? kBrand : kPeachStrong, child: Icon(video ? Icons.play_arrow_rounded : Icons.picture_as_pdf, color: video ? Colors.white : kBrand));
  }
}
