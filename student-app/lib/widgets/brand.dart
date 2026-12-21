import 'package:flutter/material.dart';

import '../core/theme.dart';

const kHeaderGradient = LinearGradient(colors: [Color(0xFFC2500D), kBrand], begin: Alignment.topLeft, end: Alignment.bottomRight);

/// Orange gradient app bar used on every screen.
class BrandAppBar extends StatelessWidget implements PreferredSizeWidget {
  const BrandAppBar({super.key, required this.title, this.leading, this.actions, this.showLogo = false});

  final String title;
  final Widget? leading;
  final List<Widget>? actions;
  final bool showLogo;

  @override
  Size get preferredSize => Size.fromHeight(showLogo ? 66 : kToolbarHeight);

  @override
  Widget build(BuildContext context) {
    // home header scales with the phone: small phones get a slightly smaller logo / name so nothing is cut
    final w = MediaQuery.sizeOf(context).width;
    final logo = w < 360 ? 34.0 : 40.0;
    final nameSize = (w / 22).clamp(14.0, 17.0);
    return _bar(logo, nameSize);
  }

  Widget _bar(double logo, double nameSize) => AppBar(
        toolbarHeight: showLogo ? 66 : null,
        flexibleSpace: showLogo
            ? ClipPath(clipper: const _WaveClipper(), child: Container(decoration: const BoxDecoration(gradient: LinearGradient(colors: [Color(0xFFF07A12), Color(0xFFB94708)], begin: Alignment.topLeft, end: Alignment.bottomRight))))
            : Container(decoration: const BoxDecoration(gradient: kHeaderGradient)),
        leading: leading,
        // home header: the menu button sits close to the logo (default slot is 56 px + 12 px spacing)
        leadingWidth: showLogo ? 46 : null,
        titleSpacing: showLogo ? 2 : null,
        title: Row(
          children: [
            if (showLogo) ...[
              Container(
                padding: const EdgeInsets.all(2.5),
                decoration: BoxDecoration(color: Colors.white, shape: BoxShape.circle, border: Border.all(color: const Color(0xFFFFD36B), width: 2)),
                child: Image.asset('assets/logo.png', width: logo, height: logo),
              ),
              const SizedBox(width: 8),
              // institute name on up to two lines at a readable size ("Shri Rajbhavani / Saraswati Dham")
              Flexible(
                child: Text(
                  title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontWeight: FontWeight.w800, fontSize: nameSize, height: 1.12, letterSpacing: 0.1),
                ),
              ),
            ] else
              // long names shrink to fit instead of being cut off
              Flexible(child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(title, maxLines: 1, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 19)))),
          ],
        ),
        actions: actions,
      );
}

/// Header background with a gentle wave along the bottom edge (home screen only).
class _WaveClipper extends CustomClipper<Path> {
  const _WaveClipper();

  @override
  Path getClip(Size size) {
    final w = size.width, h = size.height;
    return Path()
      ..lineTo(0, h - 14)
      ..quadraticBezierTo(w * 0.25, h + 4, w * 0.5, h - 10)
      ..quadraticBezierTo(w * 0.78, h - 24, w, h - 6)
      ..lineTo(w, 0)
      ..close();
  }

  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
}

/// Orange/white two-way switch used for tabs inside a screen (Year 1/2/3, Upcoming/Completed...).
class PillTabs<T> extends StatelessWidget {
  const PillTabs({super.key, required this.options, required this.value, required this.onChanged, this.counts});

  final Map<T, String> options;
  final T value;
  final ValueChanged<T> onChanged;

  /// optional number shown next to each label (e.g. tests in each tab)
  final Map<T, int>? counts;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(30), border: Border.all(color: kBorder)),
        child: Row(
          children: [
            for (final e in options.entries)
              Expanded(
                child: Semantics(
                  selected: e.key == value,
                  button: true,
                  child: GestureDetector(
                    behavior: HitTestBehavior.opaque,
                    onTap: () => onChanged(e.key),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 200),
                      curve: Curves.easeOut,
                      padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 4),
                      decoration: BoxDecoration(color: e.key == value ? kOrange : Colors.transparent, borderRadius: BorderRadius.circular(26)),
                      child: Center(
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          child: Text(
                            (counts?[e.key] ?? 0) > 0 ? '${e.value} (${counts![e.key]})' : e.value,
                            maxLines: 1,
                            // one size for every tab (counts make labels longer; FittedBox only as a last resort)
                            style: TextStyle(fontSize: (counts == null && options.length < 4) ? 14 : 12.5, fontWeight: FontWeight.w700, color: e.key == value ? Colors.white : kInk),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      );
}
