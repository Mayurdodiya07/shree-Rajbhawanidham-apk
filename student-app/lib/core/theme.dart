import 'package:flutter/material.dart';

/// Design system of the student app (Shri Rajbhavani Saraswati Dham: orange + cream identity).
/// Every screen uses these tokens, so colours, radii and sizes stay consistent.
///
/// Light and dark: the neutral tokens (page, card, text, borders, tints) are getters that follow [isDarkMode].
/// The whole app is rebuilt when the theme changes (see main.dart), so every screen picks up the new values.
/// Brand oranges and semantic colours are the same in both themes.

bool _dark = false;
bool get isDarkMode => _dark;

/// Called by main.dart before the MaterialApp is (re)built.
void applyThemeBrightness(bool dark) => _dark = dark;

// ---- brand (same in both themes) ----
const kOrange = Color(0xFFE96B0C); // primary orange (actions, highlights)
const kBrand = Color(0xFFA94308); // dark orange (app bar, headings on light backgrounds)
// ---- neutrals (theme-aware) ----
Color get kCream => _dark ? const Color(0xFF15110E) : const Color(0xFFFFF9F1); // page background
Color get kSurface => _dark ? const Color(0xFF221C18) : const Color(0xFFFFFFFF); // cards
Color get kPeachSoft => _dark ? const Color(0xFF3B271A) : const Color(0xFFFFF1E4); // tinted panels, selected states
Color get kPeachStrong => _dark ? const Color(0xFF55331C) : const Color(0xFFFFE0C4); // stronger tint (selected chips, borders on tint)
Color get kInk => _dark ? const Color(0xFFF3EDE7) : const Color(0xFF202B3A); // primary text
Color get kMuted => _dark ? const Color(0xFFADA59D) : const Color(0xFF75808D); // secondary text
Color get kBorder => _dark ? const Color(0xFF3B332D) : const Color(0xFFF0E4D6);
Color get kLine => _dark ? const Color(0xFF443B34) : const Color(0xFFE7E5E4); // neutral outlines
Color get kTintRed => _dark ? const Color(0xFF4A2224) : const Color(0xFFFEE2E2);
Color get kTintAmber => _dark ? const Color(0xFF473817) : const Color(0xFFFEF3C7);
Color get kTintGreen => _dark ? const Color(0xFF173D33) : const Color(0xFFDCF5EC);
Color get kTintBlue => _dark ? const Color(0xFF1C2D47) : const Color(0xFFE3EDFC);
Color get kTintSlate => _dark ? const Color(0xFF2C2622) : const Color(0xFFF1F5F9);
/// headings / links that sit on the page background (dark orange is too dim on a dark page)
Color get kBrandText => _dark ? const Color(0xFFF59A57) : kBrand;
// ---- semantic ----
const kSuccess = Color(0xFF159B78);
const kWarning = Color(0xFFE5A12B);
const kError = Color(0xFFDC4C55);
// ---- feature accents (so not everything is orange) ----
const kAccentBlue = Color(0xFF3475DB);
const kAccentPurple = Color(0xFF7C4DDB);
const kAccentTeal = Color(0xFF0F9D9A);

// ---- spacing / shape ----
const kGap = 16.0; // screen padding
const kRadius = 16.0; // cards
const kRadiusSmall = 12.0; // chips, inner tiles
const kButtonHeight = 50.0;

/// Soft shadow for raised elements (used sparingly: hero, bottom bar)
List<BoxShadow> get kSoftShadow => [BoxShadow(color: _dark ? const Color(0x66000000) : const Color(0x14A94308), blurRadius: 18, offset: const Offset(0, 6))];

ThemeData buildTheme({bool dark = false}) {
  final scheme = ColorScheme.fromSeed(seedColor: kOrange, brightness: dark ? Brightness.dark : Brightness.light, primary: dark ? const Color(0xFFF08A3C) : kBrand, secondary: kOrange, surface: kSurface, error: kError);
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, brightness: dark ? Brightness.dark : Brightness.light);
  final text = base.textTheme.apply(bodyColor: kInk, displayColor: kInk);
  return base.copyWith(
    scaffoldBackgroundColor: kCream,
    textTheme: text.copyWith(
      titleLarge: text.titleLarge?.copyWith(fontWeight: FontWeight.w800, letterSpacing: -0.2),
      titleMedium: text.titleMedium?.copyWith(fontWeight: FontWeight.w700),
      bodyMedium: text.bodyMedium?.copyWith(height: 1.35),
    ),
    appBarTheme: AppBarTheme(
      titleTextStyle: text.titleLarge?.copyWith(fontSize: 20, fontWeight: FontWeight.w800, color: Colors.white),
      backgroundColor: dark ? const Color(0xFF5A260A) : kBrand,
      foregroundColor: Colors.white,
      elevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: kSurface,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(kRadius), side: BorderSide(color: kBorder)),
    ),
    dialogTheme: DialogThemeData(backgroundColor: kSurface),
    bottomSheetTheme: BottomSheetThemeData(backgroundColor: kSurface, surfaceTintColor: Colors.transparent),
    dividerTheme: DividerThemeData(color: kBorder, thickness: 1),
    listTileTheme: ListTileThemeData(iconColor: kBrandText, titleTextStyle: text.titleMedium?.copyWith(fontSize: 15, fontWeight: FontWeight.w600, color: kInk), subtitleTextStyle: text.bodyMedium?.copyWith(fontSize: 13, color: kMuted)),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: kBrand,
        foregroundColor: Colors.white,
        minimumSize: const Size.fromHeight(kButtonHeight),
        textStyle: text.labelLarge?.copyWith(fontSize: 15, fontWeight: FontWeight.w700),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: kBrandText,
        // natural width (NOT Size.fromHeight): an outlined button placed in a Row without Expanded must still lay out.
        // It still fills the width wherever the parent stretches it (ListView, Column with stretch, Expanded).
        minimumSize: const Size(64, kButtonHeight),
        side: BorderSide(color: kBorder, width: 1.4),
        textStyle: text.labelLarge?.copyWith(fontSize: 15, fontWeight: FontWeight.w700),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    ),
    textButtonTheme: TextButtonThemeData(style: TextButton.styleFrom(foregroundColor: kBrandText, textStyle: text.labelLarge?.copyWith(fontWeight: FontWeight.w700))),
    chipTheme: ChipThemeData(
      backgroundColor: kSurface,
      selectedColor: kPeachSoft,
      side: BorderSide(color: kBorder),
      labelStyle: text.labelLarge?.copyWith(color: kInk, fontWeight: FontWeight.w600),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: kSurface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: kBorder)),
      enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: kBorder)),
      focusedBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: const BorderSide(color: kOrange, width: 1.6)),
      hintStyle: text.bodyMedium?.copyWith(color: kMuted),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: dark ? const Color(0xFF3B332D) : const Color(0xFF202B3A),
      contentTextStyle: text.bodyMedium?.copyWith(color: Colors.white),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: kOrange, linearTrackColor: kPeachSoft),
    checkboxTheme: CheckboxThemeData(
      fillColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? kOrange : null),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(5)),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : null),
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? kOrange : null),
    ),
    // light, modern bottom bar: tinted pill behind the active icon, orange icon + label
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: kSurface,
      surfaceTintColor: Colors.transparent,
      height: 64,
      elevation: 0,
      indicatorColor: kPeachSoft,
      indicatorShape: const StadiumBorder(),
      iconTheme: WidgetStateProperty.resolveWith(
        (st) => IconThemeData(size: 24, color: st.contains(WidgetState.selected) ? kOrange : kMuted),
      ),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (st) => text.labelSmall?.copyWith(fontSize: 11.5, fontWeight: st.contains(WidgetState.selected) ? FontWeight.w800 : FontWeight.w600, color: st.contains(WidgetState.selected) ? kBrandText : kMuted),
      ),
      labelPadding: const EdgeInsets.only(top: 2),
    ),
  );
}
