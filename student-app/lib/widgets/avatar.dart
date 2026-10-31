import 'package:flutter/material.dart';

import '../core/config.dart';
import '../core/session.dart';
import '../core/theme.dart';

String initialsOf(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).toList();
  if (parts.isEmpty) return '?';
  return parts.take(2).map((p) => p[0].toUpperCase()).join();
}

/// The student's profile photo, or their initials when no photo is set. Rebuilds when the photo changes.
class StudentAvatar extends StatelessWidget {
  const StudentAvatar({super.key, this.radius = 28});
  final double radius;

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Session.instance,
      builder: (context, _) {
        final url = resolveUrl(Session.instance.user?['avatar'] as String?);
        // The file name changes on every upload, so the network image cache never shows a stale photo.
        return CircleAvatar(
          radius: radius,
          backgroundColor: const Color(0xFFFFE4D0),
          backgroundImage: url.isEmpty ? null : NetworkImage(url),
          onBackgroundImageError: url.isEmpty ? null : (_, _) {},
          child: url.isEmpty
              ? Text(initialsOf(Session.instance.name), style: TextStyle(color: kBrand, fontWeight: FontWeight.w800, fontSize: radius * 0.7))
              : null,
        );
      },
    );
  }
}
