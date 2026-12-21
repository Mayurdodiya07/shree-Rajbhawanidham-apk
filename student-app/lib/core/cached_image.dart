import 'package:cached_network_image/cached_network_image.dart';
import 'package:flutter/material.dart';
import 'package:flutter_cache_manager/flutter_cache_manager.dart';

/// Disk cache for the app's public pictures: home banners, offer pop-ups, batch covers, subject images and
/// video / material thumbnails. A picture is downloaded once, then shown from the phone, even on a slow or no
/// connection. Never use this for private files (question images, doubts, payment proofs, profile photos).
///
/// The server adds "?e=..&s=.." to every /uploads link and that part changes once a day, so the cache key is the
/// link without its query: the same file is not downloaded again tomorrow. An admin who replaces a banner uploads a
/// new file name, so a new picture always shows up.
class AppImageCache {
  AppImageCache._();

  static final CacheManager manager = CacheManager(
    Config('rbsdImages', stalePeriod: const Duration(days: 30), maxNrOfCacheObjects: 400),
  );

  /// Cache key for [url]: the address without "?e=..&s=..".
  static String keyFor(String url) {
    final q = url.indexOf('?');
    return q < 0 ? url : url.substring(0, q);
  }

  /// Picture provider for [url] that reads from / writes to the disk cache.
  static ImageProvider provider(String url) =>
      CachedNetworkImageProvider(url, cacheKey: keyFor(url), cacheManager: manager);

  /// Downloads [urls] into the cache in the background (e.g. all slides of the banner slider), so they show instantly.
  static void prefetch(BuildContext context, Iterable<String> urls) {
    for (final u in urls) {
      if (u.isEmpty) continue;
      precacheImage(provider(u), context, onError: (_, _) {}); // offline / broken link: simply skipped
    }
  }
}

/// Drop-in for `Image.network` that uses [AppImageCache]. [error] is shown when the picture cannot be loaded.
class AppImage extends StatelessWidget {
  const AppImage(this.url, {super.key, this.fit, this.width, this.height, this.error});

  final String url;
  final BoxFit? fit;
  final double? width;
  final double? height;
  final Widget? error;

  @override
  Widget build(BuildContext context) {
    return CachedNetworkImage(
      imageUrl: url,
      cacheKey: AppImageCache.keyFor(url),
      cacheManager: AppImageCache.manager,
      fit: fit,
      width: width,
      height: height,
      fadeInDuration: const Duration(milliseconds: 200),
      fadeOutDuration: Duration.zero,
      errorWidget: (_, _, _) => error ?? const SizedBox.shrink(),
    );
  }
}
