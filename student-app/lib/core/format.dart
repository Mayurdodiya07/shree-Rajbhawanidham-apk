import 'package:intl/intl.dart';

import 'session.dart';

/// Picks the text for the student's language from `{en, gu, hi}` (falls back to any available).
String loc(dynamic value, {String? lang}) {
  if (value == null) return '';
  if (value is String) return value;
  if (value is Map) {
    final l = lang ?? Session.instance.lang;
    for (final k in [l, 'en', 'gu', 'hi']) {
      final v = value[k];
      if (v is String && v.isNotEmpty) return v;
    }
  }
  return '';
}

DateTime? parseDate(dynamic v) => v == null ? null : DateTime.tryParse('$v')?.toLocal();

String fmtDate(dynamic v) {
  final d = parseDate(v);
  return d == null ? '—' : DateFormat('d MMM y').format(d);
}

String fmtDateTime(dynamic v) {
  final d = parseDate(v);
  return d == null ? '—' : DateFormat('d MMM y, h:mm a').format(d);
}

String fmtMoney(dynamic v) {
  final n = (v is num) ? v : num.tryParse('$v') ?? 0;
  return NumberFormat.currency(locale: 'en_IN', symbol: '₹', decimalDigits: 0).format(n);
}

String fmtNum(num n) => n == n.roundToDouble() ? n.toInt().toString() : n.toStringAsFixed(2);
