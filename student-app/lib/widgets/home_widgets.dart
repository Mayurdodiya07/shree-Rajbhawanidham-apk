import 'package:flutter/material.dart';

import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';

// Home-screen palette: aliases of the shared design tokens (core/theme.dart)
Color get kPeach => kPeachSoft;
Color get kBorderWarm => kBorder;
const kGreen = kSuccess;
const kBlue = kAccentBlue;
const kRed = kError;

/// White rounded card with a warm border and a soft shadow.
class WarmCard extends StatelessWidget {
  const WarmCard({super.key, required this.child, this.onTap, this.padding = const EdgeInsets.all(14)});
  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => Container(
        decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(18), border: Border.all(color: kBorderWarm), boxShadow: kSoftShadow),
        child: Material(
          color: Colors.transparent,
          borderRadius: BorderRadius.circular(18),
          clipBehavior: Clip.antiAlias,
          child: InkWell(onTap: onTap, child: Padding(padding: padding, child: child)),
        ),
      );
}

/// "Good morning, Name" + date, over a faint temple illustration.
class WelcomeSection extends StatelessWidget {
  const WelcomeSection({super.key, required this.greeting, required this.name, this.daysLeft});
  final String greeting;
  final String name;
  final int? daysLeft;

  @override
  Widget build(BuildContext context) {
    return Stack(clipBehavior: Clip.none, children: [
      const Positioned(right: -8, top: -6, bottom: 0, child: Opacity(opacity: 0.55, child: SizedBox(width: 170, child: CustomPaint(painter: _TemplePainter())))),
      Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
          const Text('🙏', style: TextStyle(fontSize: 38)),
          const SizedBox(width: 12),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(name.isEmpty ? greeting : '$greeting,', maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 21, fontWeight: FontWeight.w800, color: kInk, height: 1.15)),
              if (name.isNotEmpty) Text(name, maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 21, fontWeight: FontWeight.w800, color: kBrand, height: 1.15)),
              const SizedBox(height: 6),
              Row(children: [
                const Icon(Icons.calendar_month_rounded, size: 17, color: kOrange),
                const SizedBox(width: 6),
                Flexible(child: FittedBox(fit: BoxFit.scaleDown, alignment: Alignment.centerLeft, child: Text(fmtDate(DateTime.now()), style: TextStyle(color: kMuted, fontWeight: FontWeight.w500)))),
              ]),
            ]),
          ),
          if (daysLeft != null && daysLeft! >= 0)
            Container(
              margin: const EdgeInsets.only(left: 8),
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(color: kPeach, borderRadius: BorderRadius.circular(14), border: Border.all(color: kBorderWarm)),
              child: Column(children: [
                Text('$daysLeft', style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w900, color: kBrand, height: 1)),
                Text(tr(daysLeft == 1 ? 'dayLeft1' : 'daysLeft'), style: const TextStyle(fontSize: 10.5, color: kBrand, fontWeight: FontWeight.w700)),
              ]),
            ),
        ]),
      ),
    ]);
  }
}

/// Very light temple silhouette (spires + flag) used behind the welcome text.
class _TemplePainter extends CustomPainter {
  const _TemplePainter();

  @override
  void paint(Canvas canvas, Size size) {
    final fill = Paint()..color = const Color(0xFFF6D9B8).withValues(alpha: 0.55);
    final w = size.width, h = size.height;
    void tower(double cx, double width, double height) {
      final base = h;
      final p = Path()
        ..moveTo(cx - width / 2, base)
        ..lineTo(cx - width / 2, base - height * 0.55)
        ..quadraticBezierTo(cx - width / 2, base - height * 0.9, cx, base - height)
        ..quadraticBezierTo(cx + width / 2, base - height * 0.9, cx + width / 2, base - height * 0.55)
        ..lineTo(cx + width / 2, base)
        ..close();
      canvas.drawPath(p, fill);
      canvas.drawRect(Rect.fromCenter(center: Offset(cx, base - height - 4), width: 3, height: 10), fill);
    }

    tower(w * 0.80, w * 0.30, h * 0.80);
    tower(w * 0.52, w * 0.20, h * 0.55);
    tower(w * 0.30, w * 0.14, h * 0.38);
    canvas.drawRect(Rect.fromLTWH(w * 0.2, h - 6, w * 0.8, 6), fill);
    final flag = Path()
      ..moveTo(w * 0.80, h * 0.02)
      ..lineTo(w * 0.80 + 22, h * 0.02 + 7)
      ..lineTo(w * 0.80, h * 0.02 + 14)
      ..close();
    canvas.drawPath(flag, Paint()..color = kOrange.withValues(alpha: 0.5));
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Saffron welcome banner with Maa Saraswati; the button opens the roadmap.
class ArambhHeroBanner extends StatelessWidget {
  const ArambhHeroBanner({super.key, required this.batchName, required this.onRoadmap, this.tag = ''});
  final String batchName;
  /// small chip above the batch name - the batch's target exam; hidden when empty
  final String tag;
  final VoidCallback onRoadmap;

  @override
  Widget build(BuildContext context) {
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(22),
        gradient: const LinearGradient(colors: [Color(0xFFF07A12), Color(0xFFB94708)], begin: Alignment.topLeft, end: Alignment.bottomRight),
        boxShadow: [BoxShadow(color: const Color(0xFFB94708).withValues(alpha: 0.28), blurRadius: 16, offset: const Offset(0, 7))],
      ),
      child: LayoutBuilder(builder: (context, c) {
        final textW = c.maxWidth * 0.58;
        return Stack(children: [
          // golden glow behind the illustration
          Positioned(right: -30, bottom: -50, child: Container(width: 240, height: 240, decoration: BoxDecoration(shape: BoxShape.circle, gradient: RadialGradient(colors: [const Color(0xFFFFC85A).withValues(alpha: 0.55), Colors.transparent])))),
          Positioned(right: 6, bottom: 0, top: 10, child: Image.asset('assets/mataji.png', fit: BoxFit.contain, alignment: Alignment.bottomRight)),
          Padding(
            padding: const EdgeInsets.fromLTRB(18, 16, 0, 16),
            child: SizedBox(
              width: textW,
              child: FittedBox(
                fit: BoxFit.scaleDown,
                alignment: Alignment.topLeft,
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  if (tag.trim().isNotEmpty) ...[
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
                      decoration: BoxDecoration(color: Colors.black.withValues(alpha: 0.16), borderRadius: BorderRadius.circular(20)),
                      child: Row(mainAxisSize: MainAxisSize.min, children: [
                        const Icon(Icons.star_rounded, size: 16, color: Color(0xFFFFD36B)),
                        const SizedBox(width: 5),
                        Text(tag.trim(), style: const TextStyle(color: Color(0xFFFFE2A8), fontWeight: FontWeight.w700, fontSize: 13)),
                      ]),
                    ),
                    const SizedBox(height: 10),
                  ],
                  Text(batchName, style: const TextStyle(color: Colors.white, fontSize: 23, fontWeight: FontWeight.w900, height: 1.1)),
                  const SizedBox(height: 6),
                  Text(tr('heroLine'), style: const TextStyle(color: Colors.white, height: 1.35, fontSize: 14)),
                  const SizedBox(height: 14),
                  FilledButton(
                    onPressed: onRoadmap,
                    style: FilledButton.styleFrom(
                      backgroundColor: Colors.white,
                      foregroundColor: kBrand,
                      minimumSize: const Size(0, 40),
                      padding: const EdgeInsets.symmetric(horizontal: 18),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(22)),
                    ),
                    child: Row(mainAxisSize: MainAxisSize.min, children: [
                      Text(tr('viewRoadmap'), style: const TextStyle(fontWeight: FontWeight.w800)),
                      const SizedBox(width: 4),
                      const Icon(Icons.chevron_right_rounded, size: 20),
                    ]),
                  ),
                ]),
              ),
            ),
          ),
        ]);
      }),
    );
  }
}

class StatItem {
  const StatItem(this.icon, this.color, this.label, this.value, {this.onTap});
  final IconData icon;
  final Color color;
  final String label;
  final String value;
  final VoidCallback? onTap;
}

/// Four statistics in one card, split by thin dividers.
class StudentStatsCard extends StatelessWidget {
  const StudentStatsCard({super.key, required this.items});
  final List<StatItem> items;

  @override
  Widget build(BuildContext context) {
    return WarmCard(
      padding: const EdgeInsets.symmetric(vertical: 14, horizontal: 4),
      child: IntrinsicHeight(
        child: Row(children: [
          for (var i = 0; i < items.length; i++) ...[
            if (i > 0) VerticalDivider(width: 1, thickness: 1, color: kBorderWarm, indent: 4, endIndent: 4),
            Expanded(
              child: InkWell(
                onTap: items[i].onTap,
                borderRadius: BorderRadius.circular(12),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 4),
                  child: Column(mainAxisSize: MainAxisSize.min, children: [
                    Icon(items[i].icon, color: items[i].color, size: 28),
                    const SizedBox(height: 6),
                    FittedBox(fit: BoxFit.scaleDown, child: Text(items[i].value, style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: kInk))),
                    const SizedBox(height: 2),
                    Text(items[i].label, textAlign: TextAlign.center, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11, color: kMuted, height: 1.2)),
                  ]),
                ),
              ),
            ),
          ],
        ]),
      ),
    );
  }
}

/// Section heading with an icon and an optional "View all →" action.
class HomeSectionHeader extends StatelessWidget {
  const HomeSectionHeader({super.key, required this.icon, required this.title, this.onViewAll});
  final IconData icon;
  final String title;
  final VoidCallback? onViewAll;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(2, 22, 2, 10),
        child: Row(children: [
          Icon(icon, color: kOrange, size: 26),
          const SizedBox(width: 10),
          Expanded(child: Text(title, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: kInk))),
          if (onViewAll != null)
            InkWell(
              onTap: onViewAll,
              borderRadius: BorderRadius.circular(8),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
                child: Row(children: [
                  Text(tr('viewAll'), style: const TextStyle(color: kOrange, fontWeight: FontWeight.w700)),
                  const SizedBox(width: 3),
                  const Icon(Icons.arrow_forward_rounded, color: kOrange, size: 18),
                ]),
              ),
            ),
        ]),
      );
}

class UpcomingEventCard extends StatelessWidget {
  const UpcomingEventCard({super.key, required this.title, required this.when, this.speaker, required this.actionLabel, required this.onAction});
  final String title;
  final String when;
  final String? speaker;
  final String actionLabel;
  final VoidCallback onAction;

  @override
  Widget build(BuildContext context) {
    return WarmCard(
      onTap: onAction,
      child: Row(children: [
        Container(
          width: 56,
          height: 56,
          decoration: BoxDecoration(color: kPeach, borderRadius: BorderRadius.circular(16)),
          child: const Stack(alignment: Alignment.center, children: [
            Icon(Icons.calendar_month_rounded, color: kOrange, size: 34),
            Positioned(right: 4, bottom: 4, child: CircleAvatar(radius: 9, backgroundColor: Colors.white, child: Icon(Icons.access_time_filled_rounded, size: 16, color: kBrand))),
          ]),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w800, color: kInk, height: 1.2)),
            if ((speaker ?? '').isNotEmpty) Text(speaker!, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: kMuted, fontSize: 12.5)),
            const SizedBox(height: 5),
            Row(children: [
              Icon(Icons.schedule_rounded, size: 16, color: kMuted),
              const SizedBox(width: 5),
              Expanded(child: Text(when, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: kMuted, fontSize: 12.5))),
            ]),
          ]),
        ),
        const SizedBox(width: 8),
        TextButton(
          onPressed: onAction,
          style: TextButton.styleFrom(backgroundColor: kPeach, foregroundColor: kBrand, padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8), minimumSize: Size.zero, tapTargetSize: MaterialTapTargetSize.shrinkWrap, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20))),
          child: Row(mainAxisSize: MainAxisSize.min, children: [
            Text(actionLabel, style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 12.5)),
            const SizedBox(width: 3),
            const Icon(Icons.arrow_forward_rounded, size: 15),
          ]),
        ),
      ]),
    );
  }
}

class NoticeCard extends StatelessWidget {
  const NoticeCard({super.key, required this.title, required this.date, required this.urgent, required this.onTap});
  final String title;
  final String date;
  final bool urgent;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final c = urgent ? kRed : kOrange;
    return WarmCard(
      onTap: onTap,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      child: Row(children: [
        Container(width: 46, height: 46, decoration: BoxDecoration(color: urgent ? kTintRed : kPeach, shape: BoxShape.circle), child: Icon(Icons.campaign_rounded, color: c, size: 26)),
        const SizedBox(width: 12),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(title, maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700, color: kInk)),
            const SizedBox(height: 2),
            Text(date, style: TextStyle(color: kMuted, fontSize: 12.5)),
          ]),
        ),
        Icon(Icons.chevron_right_rounded, color: kMuted),
      ]),
    );
  }
}
