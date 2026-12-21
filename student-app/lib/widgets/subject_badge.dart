import 'package:flutter/material.dart';

import '../core/subject_images.dart';

/// Rounded square picture for a subject / topic: gradient, soft shapes and one large icon.
/// Same look at any size, so a list of topics always looks tidy.
class SubjectBadge extends StatelessWidget {
  const SubjectBadge({super.key, required this.size, this.paper, this.text, this.radius});
  final double size;
  final String? paper;
  final String? text;
  final double? radius;

  @override
  Widget build(BuildContext context) {
    final s = subjectStyleFor(paper: paper, text: text);
    return ClipRRect(
      borderRadius: BorderRadius.circular(radius ?? size * 0.24),
      child: SizedBox(
        width: size,
        height: size,
        child: DecoratedBox(
          decoration: BoxDecoration(gradient: LinearGradient(begin: Alignment.topLeft, end: Alignment.bottomRight, colors: [s.dark, s.light])),
          child: Stack(children: [
            Positioned(right: -size * 0.2, bottom: -size * 0.2, child: _dot(size * 0.75, 0.14)),
            Positioned(left: -size * 0.14, top: -size * 0.14, child: _dot(size * 0.5, 0.12)),
            Center(child: Icon(s.icon, size: size * 0.52, color: Colors.white)),
          ]),
        ),
      ),
    );
  }

  Widget _dot(double d, double alpha) => Container(width: d, height: d, decoration: BoxDecoration(shape: BoxShape.circle, color: Colors.white.withValues(alpha: alpha)));
}
