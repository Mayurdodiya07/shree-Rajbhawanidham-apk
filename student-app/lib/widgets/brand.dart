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
  Size get preferredSize => const Size.fromHeight(kToolbarHeight);

  @override
  Widget build(BuildContext context) => AppBar(
        flexibleSpace: Container(decoration: const BoxDecoration(gradient: kHeaderGradient)),
        leading: leading,
        titleSpacing: showLogo ? 12 : null,
        title: Row(
          children: [
            if (showLogo) ...[
              Container(
                padding: const EdgeInsets.all(2),
                decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                child: Image.asset('assets/logo.png', width: 32, height: 32),
              ),
              const SizedBox(width: 10),
            ],
            // long names (e.g. the full Gujarati institute name) shrink to fit instead of being cut off
            Flexible(child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(title, maxLines: 1, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 19)))),
          ],
        ),
        actions: actions,
      );
}

/// Orange/white two-way switch used for tabs inside a screen (Year 1/2/3, Upcoming/Completed...).
class PillTabs<T> extends StatelessWidget {
  const PillTabs({super.key, required this.options, required this.value, required this.onChanged});

  final Map<T, String> options;
  final T value;
  final ValueChanged<T> onChanged;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(color: Colors.white, borderRadius: BorderRadius.circular(30), border: Border.all(color: const Color(0xFFFDE6D3))),
        child: Row(
          children: [
            for (final e in options.entries)
              Expanded(
                child: GestureDetector(
                  behavior: HitTestBehavior.opaque,
                  onTap: () => onChanged(e.key),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 180),
                    padding: const EdgeInsets.symmetric(vertical: 10),
                    decoration: BoxDecoration(color: e.key == value ? kOrange : Colors.transparent, borderRadius: BorderRadius.circular(26)),
                    child: Center(
                      child: Text(e.value, style: TextStyle(fontWeight: FontWeight.w700, color: e.key == value ? Colors.white : kInk)),
                    ),
                  ),
                ),
              ),
          ],
        ),
      );
}
