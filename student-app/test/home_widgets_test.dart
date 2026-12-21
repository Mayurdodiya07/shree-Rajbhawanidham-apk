import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajbhavani_student/widgets/home_widgets.dart';
import 'package:rajbhavani_student/core/theme.dart';

void main() {
  for (final w in [320.0, 360.0, 411.0]) {
    testWidgets('home widgets fit at width $w', (t) async {
      t.view.physicalSize = Size(w * 2, 1800);
      t.view.devicePixelRatio = 2;
      addTearDown(t.view.reset);
      await t.pumpWidget(MaterialApp(
        home: Scaffold(
          body: ListView(padding: const EdgeInsets.all(16), children: [
            const WelcomeSection(greeting: 'Good morning', name: 'Mayursinh Dodiya Very Long Name', daysLeft: 120),
            SizedBox(height: 204, child: ArambhHeroBanner(batchName: 'Arambh Batch 2026', onRoadmap: () {})),
            const SizedBox(height: 12),
            const StudentStatsCard(items: [
              StatItem(Icons.check, kGreen, 'Tests completed', '12'),
              StatItem(Icons.trending_up, kBlue, 'Average score', '100%'),
              StatItem(Icons.schedule, kOrange, 'Study hours', '123.5 h'),
              StatItem(Icons.fire_extinguisher, kRed, 'Study streak', '10 days'),
            ]),
            const HomeSectionHeader(icon: Icons.event, title: 'Upcoming events', onViewAll: _noop),
            UpcomingEventCard(title: 'Monthly Current Affairs Test (sample)', when: '28 Nov 2026, 10:00 AM', speaker: 'Speaker', actionLabel: 'Join Now', onAction: () {}),
            const SizedBox(height: 10),
            NoticeCard(title: 'Welcome to Arambh Batch, a very long notice title that wraps', date: '19 Oct 2026', urgent: false, onTap: () {}),
          ]),
        ),
      ));
      expect(t.takeException(), isNull);
    });
  }
}

void _noop() {}
