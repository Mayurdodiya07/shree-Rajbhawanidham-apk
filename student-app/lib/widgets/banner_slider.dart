import 'dart:async';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/config.dart';
import '../core/cached_image.dart';
import '../core/format.dart';
import '../core/theme.dart';
import 'brand.dart';

/// Home-screen slider: the built-in welcome card first, then offers/banners added by the admin.
class BannerSlider extends StatefulWidget {
  const BannerSlider({super.key, required this.first, required this.banners});

  final Widget first;
  final List<Map<String, dynamic>> banners;

  @override
  State<BannerSlider> createState() => _BannerSliderState();
}

class _BannerSliderState extends State<BannerSlider> {
  final _controller = PageController();
  Timer? _timer;
  int _page = 0;

  int get _count => widget.banners.length + 1;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _prefetch());
    _timer = Timer.periodic(const Duration(seconds: 5), (_) {
      if (!mounted || _count < 2 || !_controller.hasClients) return;
      _controller.animateToPage((_page + 1) % _count, duration: const Duration(milliseconds: 450), curve: Curves.easeInOut);
    });
  }

  /// Downloads every slide now (into the disk cache), so the next slide shows at once even on a slow network.
  void _prefetch() {
    if (!mounted) return;
    AppImageCache.prefetch(context, widget.banners.map((b) => resolveUrl(b['image'] as String?)));
  }

  @override
  void didUpdateWidget(BannerSlider old) {
    super.didUpdateWidget(old);
    if (old.banners != widget.banners) WidgetsBinding.instance.addPostFrameCallback((_) => _prefetch());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _controller.dispose();
    super.dispose();
  }

  Future<void> _open(Map<String, dynamic> b) async {
    final link = (b['link'] as String?)?.trim() ?? '';
    if (link.isEmpty) return;
    final uri = Uri.tryParse(link);
    if (uri == null) return;
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        SizedBox(
          height: (MediaQuery.sizeOf(context).width * 0.5).clamp(164.0, 204.0), // smaller on small phones
          child: PageView.builder(
            controller: _controller,
            itemCount: _count,
            onPageChanged: (i) => setState(() => _page = i),
            itemBuilder: (context, i) => Padding(
              padding: EdgeInsets.only(right: _count > 1 && i < _count - 1 ? 8 : 0, left: i > 0 ? 8 : 0),
              child: i == 0 ? widget.first : _BannerCard(banner: widget.banners[i - 1], onTap: () => _open(widget.banners[i - 1])),
            ),
          ),
        ),
        if (_count > 1) ...[
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              for (var i = 0; i < _count; i++)
                AnimatedContainer(
                  duration: const Duration(milliseconds: 250),
                  margin: const EdgeInsets.symmetric(horizontal: 3),
                  width: i == _page ? 18 : 6,
                  height: 6,
                  decoration: BoxDecoration(color: i == _page ? kOrange : const Color(0xFFFFD2B0), borderRadius: BorderRadius.circular(3)),
                ),
            ],
          ),
        ],
      ],
    );
  }
}

class _BannerCard extends StatelessWidget {
  const _BannerCard({required this.banner, required this.onTap});
  final Map<String, dynamic> banner;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final image = resolveUrl(banner['image'] as String?);
    final title = loc(banner['title']);
    final subtitle = loc(banner['subtitle']);
    final hasLink = ((banner['link'] as String?) ?? '').trim().isNotEmpty;

    return GestureDetector(
      onTap: hasLink ? onTap : null,
      child: Container(
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(gradient: kHeaderGradient, borderRadius: BorderRadius.circular(16)),
        child: Stack(
          fit: StackFit.expand,
          children: [
            if (image.isNotEmpty) AppImage(image, fit: BoxFit.cover, error: const SizedBox.shrink()),
            if (image.isNotEmpty)
              const DecoratedBox(
                decoration: BoxDecoration(gradient: LinearGradient(colors: [Color(0xCC000000), Color(0x00000000)], begin: Alignment.bottomCenter, end: Alignment.topCenter)),
              ),
            Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                mainAxisAlignment: MainAxisAlignment.end,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(title, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, fontSize: 20, fontWeight: FontWeight.w900, height: 1.2)),
                  if (subtitle.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(subtitle, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(color: Colors.white, height: 1.3)),
                  ],
                  if (hasLink) ...[
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                      decoration: BoxDecoration(color: kOrange, borderRadius: BorderRadius.circular(18)),
                      child: const Text('Know more', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 12.5)),
                    ),
                  ],
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
