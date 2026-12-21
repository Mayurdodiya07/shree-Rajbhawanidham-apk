import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rajbhavani_student/core/theme.dart';

/// Regression: the admission form's Back / Continue row disappeared because the theme gave OutlinedButton an
/// infinite minimum width (Size.fromHeight). A themed OutlinedButton must lay out inside a Row without Expanded.
void main() {
  for (final dark in [false, true]) {
    testWidgets('Back + Continue row lays out (${dark ? 'dark' : 'light'} theme)', (t) async {
      applyThemeBrightness(dark);
      addTearDown(() => applyThemeBrightness(false));
      await t.pumpWidget(MaterialApp(
        theme: buildTheme(dark: dark),
        home: Scaffold(
          body: Row(children: [
            OutlinedButton(onPressed: () {}, child: const Text('Back')),
            const SizedBox(width: 12),
            Expanded(child: FilledButton(onPressed: () {}, child: const Text('Continue'))),
          ]),
        ),
      ));
      expect(t.takeException(), isNull);
      expect(find.text('Back'), findsOneWidget);
      expect(find.text('Continue'), findsOneWidget);
      expect(t.getSize(find.byType(OutlinedButton)).width, lessThan(300)); // natural width, not the whole row
      expect(t.getSize(find.byType(OutlinedButton)).height, kButtonHeight);
    });
  }

  testWidgets('OutlinedButton still fills the width when the parent stretches it', (t) async {
    await t.pumpWidget(MaterialApp(
      theme: buildTheme(),
      home: Scaffold(body: ListView(children: [OutlinedButton(onPressed: () {}, child: const Text('Full width'))])),
    ));
    expect(t.takeException(), isNull);
    expect(t.getSize(find.byType(OutlinedButton)).width, 800); // test screen width
  });
}
