import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/cached_image.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';
import 'reader_screen.dart';
import 'study_screen.dart';

/// YouTube watch / live / short links become the embeddable player page so the class plays inside the app.
String liveEmbedUrl(String raw) {
  final u = Uri.tryParse(raw);
  if (u == null) return raw;
  final host = u.host.toLowerCase();
  String? id;
  if (host.contains('youtu.be')) {
    id = u.pathSegments.isNotEmpty ? u.pathSegments.first : null;
  } else if (host.contains('youtube.com')) {
    if (u.queryParameters['v'] != null) {
      id = u.queryParameters['v'];
    } else if (u.pathSegments.length >= 2 && const ['live', 'embed', 'shorts'].contains(u.pathSegments.first)) {
      id = u.pathSegments[1];
    }
  }
  if (id == null || id.isEmpty) return raw;
  return 'https://www.youtube.com/embed/$id?autoplay=1&playsinline=1&rel=0&modestbranding=1';
}

class LiveScreen extends StatelessWidget {
  const LiveScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(appBar: BrandAppBar(title: tr('liveClasses')), body: const _LiveBody());
}

class _LiveBody extends StatelessWidget {
  const _LiveBody();

  Future<List<Map<String, dynamic>>> _load() async {
    final res = await Api.instance.get('/student/live');
    return (res['data'] as List).cast<Map<String, dynamic>>();
  }

  Future<void> _join(BuildContext context, Map<String, dynamic> c) async {
    final url = '${c['streamUrl'] ?? ''}'.trim();
    if (url.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('liveLinkSoon'))));
      return;
    }
    try {
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReaderScreen(title: loc(c['title']), url: liveEmbedUrl(url))));
    } catch (_) {
      final ok = await launchUrl(Uri.parse(url), mode: LaunchMode.externalApplication);
      if (!ok && context.mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('liveOpenFailed'))));
    }
  }

  @override
  Widget build(BuildContext context) {
    return AsyncView<List<Map<String, dynamic>>>(
      load: _load,
      builder: (context, list) {
        if (list.isEmpty) {
          return PageList(children: [
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 60),
              child: Column(children: [
                Icon(Icons.live_tv_rounded, size: 56, color: kMuted),
                const SizedBox(height: 12),
                Text(tr('liveNone'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800)),
                const SizedBox(height: 6),
                Text(tr('liveNoneHint'), textAlign: TextAlign.center, style: TextStyle(color: kMuted)),
              ]),
            ),
          ]);
        }
        return PageList(children: [for (final c in list) _LiveCard(c, onJoin: () => _join(context, c))]);
      },
    );
  }
}

class _LiveCard extends StatelessWidget {
  const _LiveCard(this.c, {required this.onJoin});
  final Map<String, dynamic> c;
  final VoidCallback onJoin;

  @override
  Widget build(BuildContext context) {
    final status = '${c['status']}';
    final live = status == 'live';
    final ended = status == 'ended';
    final cancelled = status == 'cancelled';
    final thumb = resolveUrl(c['thumbnail'] as String?);
    final rec = c['recording'] is Map ? (c['recording'] as Map).cast<String, dynamic>() : null;
    final subject = c['subject'] is Map ? loc((c['subject'] as Map)['name']) : '';
    final meta = [if (subject.isNotEmpty) subject, if ('${c['instructor'] ?? ''}'.isNotEmpty) '${c['instructor']}'].join(' · ');
    final color = live ? Colors.red : (cancelled ? kMuted : (ended ? kMuted : const Color(0xFF2563EB)));
    final label = live ? tr('liveNow') : (cancelled ? tr('liveCancelled') : (ended ? tr('liveEnded') : tr('liveUpcoming')));

    return Card(
      clipBehavior: Clip.antiAlias,
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (thumb.isNotEmpty) AspectRatio(aspectRatio: 16 / 9, child: AppImage(thumb, fit: BoxFit.cover, error: const SizedBox())),
        Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(8)),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  if (live) Container(width: 7, height: 7, margin: const EdgeInsets.only(right: 5), decoration: const BoxDecoration(color: Colors.red, shape: BoxShape.circle)),
                  Text(label, style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w800)),
                ]),
              ),
              const SizedBox(width: 8),
              Expanded(child: Text(fmtDateTime(c['scheduledAt']), style: TextStyle(color: kMuted, fontSize: 12.5))),
            ]),
            const SizedBox(height: 8),
            Text(loc(c['title']), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, height: 1.25)),
            if (meta.isNotEmpty) ...[const SizedBox(height: 3), Text(meta, style: TextStyle(color: kMuted, fontSize: 12.5))],
            if (live || (ended && rec == null && '${c['streamUrl'] ?? ''}'.isNotEmpty) || rec != null) ...[
              const SizedBox(height: 12),
              if (live)
                FilledButton.icon(
                  style: FilledButton.styleFrom(backgroundColor: Colors.red, minimumSize: const Size.fromHeight(46)),
                  onPressed: onJoin,
                  icon: const Icon(Icons.play_circle_fill),
                  label: Text(tr('liveJoin')),
                )
              else if (rec != null)
                OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(46)),
                  onPressed: () => openMaterial(context, rec),
                  icon: const Icon(Icons.ondemand_video),
                  label: Text(tr('liveWatchRecording')),
                )
              else
                OutlinedButton.icon(
                  style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(46)),
                  onPressed: onJoin,
                  icon: const Icon(Icons.ondemand_video),
                  label: Text(tr('liveWatchRecording')),
                ),
            ],
          ]),
        ),
      ]),
    );
  }
}
