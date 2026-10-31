import 'package:flutter/material.dart';

const kBrand = Color(0xFFA3420A);
const kOrange = Color(0xFFEA6A0F);
const kCream = Color(0xFFFFFAF5);
const kInk = Color(0xFF1E293B);
const kMuted = Color(0xFF64748B);

ThemeData buildTheme() {
  final scheme = ColorScheme.fromSeed(seedColor: kOrange, primary: kBrand, surface: Colors.white);
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: kCream,
    appBarTheme: const AppBarTheme(
      backgroundColor: kBrand,
      foregroundColor: Colors.white,
      elevation: 0,
      centerTitle: false,
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(14),
        side: const BorderSide(color: Color(0xFFFDE6D3)),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: kBrand,
        minimumSize: const Size.fromHeight(48),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Colors.white,
      height: 60,
      indicatorColor: kOrange,
      iconTheme: WidgetStateProperty.resolveWith(
        (st) => IconThemeData(size: 22, color: st.contains(WidgetState.selected) ? Colors.white : kMuted),
      ),
      labelTextStyle: WidgetStateProperty.all(const TextStyle(fontSize: 11, fontWeight: FontWeight.w600)),
      labelPadding: const EdgeInsets.only(top: 2),
    ),
  );
}
