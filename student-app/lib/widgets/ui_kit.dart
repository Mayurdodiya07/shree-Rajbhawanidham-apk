import 'dart:async';

import 'package:flutter/material.dart';

import '../core/theme.dart';

/// Reusable building blocks of the design system (see core/theme.dart for the tokens).

/// Section title with an optional action on the right ("View all").
class AppSectionHeader extends StatelessWidget {
  const AppSectionHeader({super.key, required this.title, this.icon, this.iconColor = kBrand, this.actionLabel, this.onAction, this.padding = const EdgeInsets.fromLTRB(2, 22, 0, 10)});
  final String title;
  final IconData? icon;
  final Color iconColor;
  final String? actionLabel;
  final VoidCallback? onAction;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) => Padding(
        padding: padding,
        child: Row(children: [
          if (icon != null) ...[Icon(icon, size: 20, color: iconColor), const SizedBox(width: 8)],
          Expanded(child: Text(title, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: kInk, letterSpacing: -0.2))),
          if (onAction != null && actionLabel != null)
            InkWell(
              borderRadius: BorderRadius.circular(8),
              onTap: onAction,
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 4),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  Text(actionLabel!, style: const TextStyle(color: kOrange, fontWeight: FontWeight.w700, fontSize: 13.5)),
                  const SizedBox(width: 2),
                  const Icon(Icons.chevron_right_rounded, size: 18, color: kOrange),
                ]),
              ),
            ),
        ]),
      );
}

/// Small coloured label: "Live", "Missed", "3 pending"...
class StatusPill extends StatelessWidget {
  const StatusPill(this.label, {super.key, this.color = kOrange, this.icon});
  final String label;
  final Color color;
  final IconData? icon;

  @override
  Widget build(BuildContext context) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(20)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          if (icon != null) ...[Icon(icon, size: 13, color: color), const SizedBox(width: 4)],
          Flexible(child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: color, fontSize: 11.5, fontWeight: FontWeight.w800))),
        ]),
      );
}

/// Rounded square icon on a tint of its colour (used in menus, quick actions, lists)
class IconBadge extends StatelessWidget {
  const IconBadge(this.icon, {super.key, this.color = kOrange, this.size = 40});
  final IconData icon;
  final Color color;
  final double size;

  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: color.withValues(alpha: 0.12), borderRadius: BorderRadius.circular(size * 0.3)),
        child: Icon(icon, color: color, size: size * 0.55),
      );
}

/// A titled group of menu rows inside one card (More screen, profile)
class MenuGroup extends StatelessWidget {
  const MenuGroup({super.key, required this.title, required this.children});
  final String title;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 18, 4, 8),
          child: Text(title.toUpperCase(), style: TextStyle(fontSize: 12, fontWeight: FontWeight.w800, color: kMuted, letterSpacing: 0.8)),
        ),
        Card(
          clipBehavior: Clip.antiAlias,
          child: Column(children: [
            for (var i = 0; i < children.length; i++) ...[
              if (i > 0) const Divider(height: 1, indent: 64),
              children[i],
            ],
          ]),
        ),
      ]);
}

class MenuRow extends StatelessWidget {
  const MenuRow({super.key, required this.icon, required this.label, required this.onTap, this.color = kOrange, this.trailing, this.subtitle, this.danger = false});
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final Color color;
  final String? trailing;
  final String? subtitle;
  final bool danger;

  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: ConstrainedBox(
          constraints: const BoxConstraints(minHeight: 56),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Row(children: [
              IconBadge(icon, color: danger ? kError : color, size: 38),
              const SizedBox(width: 14),
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, mainAxisSize: MainAxisSize.min, children: [
                  Text(label, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: danger ? kError : kInk)),
                  if (subtitle != null) Text(subtitle!, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12.5, color: kMuted)),
                ]),
              ),
              if (trailing != null)
                Flexible(child: Padding(padding: const EdgeInsets.only(left: 8), child: Text(trailing!, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: kMuted, fontSize: 13)))),
              if (!danger) Icon(Icons.chevron_right_rounded, color: kMuted),
            ]),
          ),
        ),
      );
}

/// One shortcut of the home quick-access grid
class QuickAction {
  const QuickAction(this.icon, this.color, this.label, this.onTap, {this.badge = 0});
  final IconData icon;
  final Color color;
  final String label;
  final VoidCallback onTap;
  final int badge;
}

/// 4-per-row grid of shortcuts (keeps 4 columns down to 320 px wide screens)
class QuickActionGrid extends StatelessWidget {
  const QuickActionGrid({super.key, required this.items});
  final List<QuickAction> items;

  @override
  Widget build(BuildContext context) => Card(
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 12, horizontal: 6),
          child: LayoutBuilder(builder: (context, c) {
            final w = c.maxWidth / 4;
            return Wrap(
              runSpacing: 10,
              children: [
                for (final a in items)
                  SizedBox(
                    width: w,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(12),
                      onTap: a.onTap,
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 6, horizontal: 2),
                        child: Column(children: [
                          Badge(
                            isLabelVisible: a.badge > 0,
                            label: Text('${a.badge}'),
                            backgroundColor: kError,
                            child: IconBadge(a.icon, color: a.color, size: 46),
                          ),
                          const SizedBox(height: 6),
                          Text(a.label, maxLines: 2, textAlign: TextAlign.center, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 11.8, fontWeight: FontWeight.w600, color: kInk, height: 1.2)),
                        ]),
                      ),
                    ),
                  ),
              ],
            );
          }),
        ),
      );
}

/// A line of the home "To do" card: icon, text, count, chevron
class TaskRow extends StatelessWidget {
  const TaskRow({super.key, required this.icon, required this.color, required this.title, this.subtitle, required this.count, required this.onTap});
  final IconData icon;
  final Color color;
  final String title;
  final String? subtitle;
  final int count;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
          child: Row(children: [
            IconBadge(icon, color: color, size: 40),
            const SizedBox(width: 12),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: TextStyle(fontWeight: FontWeight.w700, color: kInk)),
                if (subtitle != null) Text(subtitle!, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(color: kMuted, fontSize: 12.5)),
              ]),
            ),
            Container(
              constraints: const BoxConstraints(minWidth: 30),
              padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
              decoration: BoxDecoration(color: count > 0 ? color : kTintSlate, borderRadius: BorderRadius.circular(20)),
              child: Text('$count', textAlign: TextAlign.center, style: TextStyle(color: count > 0 ? Colors.white : kMuted, fontWeight: FontWeight.w800, fontSize: 13)),
            ),
            const SizedBox(width: 4),
            Icon(Icons.chevron_right_rounded, color: kMuted),
          ]),
        ),
      );
}

/// Rebuilds every [every] so "starts in 2h 15m" style labels stay correct while the screen is open.
class LiveCountdown extends StatefulWidget {
  const LiveCountdown({super.key, required this.target, required this.builder, this.every = const Duration(seconds: 30)});
  final DateTime target;
  final Widget Function(BuildContext context, Duration left) builder;
  final Duration every;

  @override
  State<LiveCountdown> createState() => _LiveCountdownState();
}

class _LiveCountdownState extends State<LiveCountdown> {
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(widget.every, (_) {
      if (mounted) setState(() {});
      if (widget.target.isBefore(DateTime.now())) _timer?.cancel();
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final left = widget.target.difference(DateTime.now());
    return widget.builder(context, left.isNegative ? Duration.zero : left);
  }
}

/// "2d 4h", "3h 20m", "12m" (short, for chips)
String shortDuration(Duration d) {
  if (d.inDays > 0) return '${d.inDays}d ${d.inHours % 24}h';
  if (d.inHours > 0) return '${d.inHours}h ${d.inMinutes % 60}m';
  return '${d.inMinutes < 1 ? 1 : d.inMinutes}m';
}

/// Placeholder shown while a screen loads (instead of a lone spinner)
class SkeletonList extends StatefulWidget {
  const SkeletonList({super.key, this.items = 5});
  final int items;

  @override
  State<SkeletonList> createState() => _SkeletonListState();
}

class _SkeletonListState extends State<SkeletonList> with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat(reverse: true);

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  Widget _bar(double w, double h) => Container(width: w, height: h, decoration: BoxDecoration(color: kPeachStrong, borderRadius: BorderRadius.circular(8)));

  @override
  Widget build(BuildContext context) => FadeTransition(
        opacity: Tween(begin: 0.45, end: 1.0).animate(_c),
        child: ListView(
          physics: const NeverScrollableScrollPhysics(),
          padding: const EdgeInsets.all(kGap),
          children: [
            for (var i = 0; i < widget.items; i++)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(kRadius), border: Border.all(color: kBorder)),
                  child: Row(children: [
                    _bar(44, 44),
                    const SizedBox(width: 14),
                    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [_bar(double.infinity, 14), const SizedBox(height: 8), _bar(120, 12)])),
                  ]),
                ),
              ),
          ],
        ),
      );
}

/// Friendly empty state: icon, title, optional message and action
class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.icon, required this.title, this.message, this.actionLabel, this.onAction});
  final IconData icon;
  final String title;
  final String? message;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 28, horizontal: 16),
        child: Column(children: [
          Container(
            width: 64,
            height: 64,
            decoration: BoxDecoration(color: kPeachSoft, shape: BoxShape.circle),
            child: Icon(icon, size: 30, color: kOrange),
          ),
          const SizedBox(height: 12),
          Text(title, textAlign: TextAlign.center, style: TextStyle(fontSize: 15.5, fontWeight: FontWeight.w700, color: kInk)),
          if (message != null) ...[const SizedBox(height: 4), Text(message!, textAlign: TextAlign.center, style: TextStyle(color: kMuted, fontSize: 13))],
          if (onAction != null && actionLabel != null) ...[
            const SizedBox(height: 12),
            OutlinedButton(onPressed: onAction, style: OutlinedButton.styleFrom(minimumSize: const Size(140, 42)), child: Text(actionLabel!)),
          ],
        ]),
      );
}
