import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/cached_image.dart';
import '../core/config.dart';
import '../core/format.dart';
import '../core/session.dart';
import 'notice_detail_screen.dart';
import 'reader_screen.dart';

bool _shownThisLaunch = false;

String _today() {
  final n = DateTime.now();
  return '${n.year}-${n.month}-${n.day}';
}

/// Same defaults as the backend (AppPopup.display) - older pop-ups without settings use these.
const _defaults = <String, dynamic>{
  'fit': 'contain', 'widthMode': 'percent', 'width': 90, 'heightMode': 'auto', 'height': 70, 'maxWidth': 480, 'maxHeight': 85,
  'position': 'center', 'overlay': true, 'overlayOpacity': 75, 'radius': 16, 'border': false, 'borderWidth': 2, 'borderColor': '#ffffff',
  'showClose': true, 'closePosition': 'outside',
};

const double _close = 34; // close button size (dp)
const double _margin = 16; // gap to the screen edge (dp)

/// Pop-up display settings from the admin, filled up with defaults
class PopupDisplay {
  PopupDisplay(Map<String, dynamic>? raw) : _d = {..._defaults, for (final e in (raw ?? const <String, dynamic>{}).entries) if (e.value != null) e.key: e.value};
  final Map<String, dynamic> _d;

  String get fit => '${_d['fit']}';
  String get widthMode => '${_d['widthMode']}';
  String get heightMode => '${_d['heightMode']}';
  double _n(String k) => ((_d[k] is num) ? _d[k] as num : num.tryParse('${_d[k]}') ?? (_defaults[k] as num)).toDouble();
  double get width => _n('width');
  double get height => _n('height');
  double get maxWidth => _n('maxWidth');
  double get maxHeight => _n('maxHeight');
  String get position => '${_d['position']}';
  bool get overlay => _d['overlay'] != false;
  double get overlayOpacity => _n('overlayOpacity').clamp(0, 100) / 100;
  double get radius => _n('radius');
  bool get border => _d['border'] == true;
  double get borderWidth => _n('borderWidth');
  Color get borderColor {
    final hex = '${_d['borderColor']}'.replaceFirst('#', '');
    final v = int.tryParse(hex, radix: 16);
    return hex.length == 6 && v != null ? Color(0xFF000000 | v) : Colors.white;
  }

  bool get showClose => _d['showClose'] != false;
  String get closePosition => '${_d['closePosition']}';
}

/// Pop-up box size (dp) for a usable screen size and the image's natural size.
/// Mirrors popupLayout() in the admin panel (PopupDisplayEditor.jsx) so the admin preview matches the phone.
({double w, double h, BoxFit fit}) popupLayout(Size screen, Size? img, PopupDisplay d) {
  final below = d.showClose && d.closePosition == 'below';
  final outside = d.showClose && d.closePosition == 'outside';
  final availW = math.max(100.0, screen.width - _margin * 2 - (outside ? _close / 2 : 0));
  final availH = math.max(100.0, screen.height - _margin * 2 - (below ? _close + 16 : 0) - (outside ? _close / 2 : 0));
  final aspect = img != null && img.width > 0 && img.height > 0 ? img.width / img.height : 3 / 4;
  final maxW = math.min(d.maxWidth, availW);
  final maxH = availH * d.maxHeight / 100;

  var w = d.widthMode == 'custom' ? d.width : d.widthMode == 'percent' ? availW * d.width / 100 : maxW;
  w = math.min(w, maxW);
  var h = d.heightMode == 'custom' ? d.height : d.heightMode == 'percent' ? availH * d.height / 100 : w / aspect;
  h = math.min(h, maxH);
  // auto height that hit the limit: shrink the width too, so a tall poster is shown whole
  if (d.heightMode == 'auto' && w / aspect > maxH && d.fit != 'cover') w = h * aspect;
  // original aspect ratio: the box hugs the image exactly
  if (d.fit == 'original') {
    if (w / h > aspect) {
      w = h * aspect;
    } else {
      h = w / aspect;
    }
  }
  return (w: w.roundToDouble(), h: h.roundToDouble(), fit: d.fit == 'cover' ? BoxFit.cover : d.fit == 'original' ? BoxFit.fill : BoxFit.contain);
}

/// Downloads (and caches) the image and returns its natural size, or null if it cannot be loaded.
Future<Size?> _loadImage(ImageProvider provider) {
  final done = Completer<Size?>();
  final stream = provider.resolve(ImageConfiguration.empty);
  late final ImageStreamListener listener;
  listener = ImageStreamListener((info, _) {
    if (!done.isCompleted) done.complete(Size(info.image.width.toDouble(), info.image.height.toDouble()));
    stream.removeListener(listener);
  }, onError: (_, _) {
    if (!done.isCompleted) done.complete(null);
    stream.removeListener(listener);
  });
  stream.addListener(listener);
  return done.future.timeout(const Duration(seconds: 20), onTimeout: () {
    stream.removeListener(listener);
    return null;
  });
}

/// Shows the admin's launch pop-up(s) once when the app opens, honouring each one's frequency
/// (every open / once a day / only once) per student, and its display settings.
Future<void> showLaunchPopups(BuildContext context) async {
  if (_shownThisLaunch) return;
  List<Map<String, dynamic>> list;
  try {
    final res = await Api.instance.get('/student/popups');
    list = (res['data'] as List).cast<Map<String, dynamic>>();
  } catch (_) {
    return; // offline: try again next time the home screen opens (the flag is only set after a successful load)
  }
  _shownThisLaunch = true;
  try {
    final prefs = await SharedPreferences.getInstance();
    final uid = Session.instance.user?['_id'] ?? '';
    for (final p in list) {
      if (!context.mounted) return;
      final key = 'popup_${uid}_${p['_id']}';
      final freq = '${p['frequency'] ?? 'daily'}';
      final seen = prefs.getString(key);
      if (freq == 'once' && seen != null) continue;
      if (freq == 'daily' && seen == _today()) continue;
      final url = resolveUrl(p['image'] as String?);
      if (url.isEmpty) continue;
      // load the picture first: the dialog then opens with the image ready (no empty box / spinner)
      final provider = AppImageCache.provider(url);
      final size = await _loadImage(provider);
      if (size == null || !context.mounted) continue; // broken image: skip it now, it is retried next launch
      await prefs.setString(key, _today());
      if (!context.mounted) return;
      final d = PopupDisplay((p['display'] as Map?)?.cast<String, dynamic>());
      await showGeneralDialog<void>(
        context: context,
        barrierDismissible: true,
        barrierLabel: 'close',
        barrierColor: d.overlay ? Colors.black.withValues(alpha: d.overlayOpacity) : Colors.transparent,
        transitionDuration: const Duration(milliseconds: 220),
        transitionBuilder: (_, a, _, child) => FadeTransition(opacity: a, child: ScaleTransition(scale: Tween(begin: 0.94, end: 1.0).animate(CurvedAnimation(parent: a, curve: Curves.easeOut)), child: child)),
        pageBuilder: (ctx, _, _) => _PopupView(popup: p, display: d, image: provider, imageSize: size),
      );
    }
  } catch (_) {
    /* nothing to show: the app just opens normally */
  }
}

class _PopupView extends StatelessWidget {
  const _PopupView({required this.popup, required this.display, required this.image, required this.imageSize});
  final Map<String, dynamic> popup;
  final PopupDisplay display;
  final ImageProvider image;
  final Size imageSize;

  bool get _tappable => ('${popup['link'] ?? ''}'.trim().isNotEmpty) || (popup['target'] != null && popup['target'] != 'none');

  void _dismiss(BuildContext context) => Navigator.of(context, rootNavigator: true).pop();

  Future<void> _open(BuildContext context) async {
    final target = '${popup['target'] ?? 'none'}';
    final link = '${popup['link'] ?? ''}'.trim();
    final nav = Navigator.of(context, rootNavigator: true);
    final root = nav.context;
    nav.pop();
    if (target != 'none') {
      if (root.mounted) openNoticeTarget(root, target);
    } else if (link.isNotEmpty) {
      final full = link.toLowerCase().startsWith('http') ? link : 'https://$link';
      if (!root.mounted) return;
      if (RegExp(r'\.(pdf|docx?|xlsx?|pptx?)(\?|$)', caseSensitive: false).hasMatch(full)) {
        await launchUrl(Uri.parse(full), mode: LaunchMode.externalApplication);
      } else {
        Navigator.of(root).push(MaterialPageRoute(builder: (_) => ReaderScreen(title: loc(popup['title']), url: full)));
      }
    }
  }

  Widget _closeButton(BuildContext context) => Semantics(
        button: true,
        label: 'Close',
        child: GestureDetector(
          onTap: () => _dismiss(context),
          child: Container(
            width: _close,
            height: _close,
            decoration: BoxDecoration(color: Colors.white, shape: BoxShape.circle, boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.3), blurRadius: 6)]),
            child: const Icon(Icons.close, size: 20, color: Color(0xFF202B3A)), // dark cross on the white button in both themes
          ),
        ),
      );

  @override
  Widget build(BuildContext context) {
    final d = display;
    return SafeArea(
      // the usable screen (inside status / navigation bars); recalculated when the phone is rotated
      child: LayoutBuilder(builder: (context, c) {
        final box = popupLayout(Size(c.maxWidth, c.maxHeight), imageSize, d);
        final radius = BorderRadius.circular(d.radius);
        final picture = Material(
          color: Colors.transparent,
          child: InkWell(
            onTap: _tappable ? () => _open(context) : null,
            borderRadius: radius,
            child: Container(
              width: box.w,
              height: box.h,
              decoration: BoxDecoration(borderRadius: radius, border: d.border ? Border.all(color: d.borderColor, width: d.borderWidth) : null),
              child: ClipRRect(
                borderRadius: d.border ? BorderRadius.circular(math.max(0, d.radius - d.borderWidth)) : radius,
                // the original upload, drawn at full quality (filterQuality high) in the chosen fit
                child: Image(image: image, width: box.w, height: box.h, fit: box.fit, filterQuality: FilterQuality.high, gaplessPlayback: true),
              ),
            ),
          ),
        );
        final withClose = Stack(clipBehavior: Clip.none, children: [
          picture,
          if (d.showClose && d.closePosition == 'top_right') Positioned(top: 8, right: 8, child: _closeButton(context)),
          if (d.showClose && d.closePosition == 'top_left') Positioned(top: 8, left: 8, child: _closeButton(context)),
          if (d.showClose && d.closePosition == 'outside') Positioned(top: -_close / 2, right: -_close / 2, child: _closeButton(context)),
        ]);
        final content = Column(mainAxisSize: MainAxisSize.min, children: [
          if (d.showClose && d.closePosition == 'outside') const SizedBox(height: _close / 2),
          withClose,
          if (d.showClose && d.closePosition == 'below') ...[const SizedBox(height: 8), _closeButton(context)],
        ]);
        return Padding(
          padding: const EdgeInsets.all(_margin),
          child: Align(
            alignment: d.position == 'top' ? Alignment.topCenter : d.position == 'bottom' ? Alignment.bottomCenter : Alignment.center,
            child: content,
          ),
        );
      }),
    );
  }
}
