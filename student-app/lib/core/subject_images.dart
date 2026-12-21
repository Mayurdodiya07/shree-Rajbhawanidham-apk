import 'package:flutter/material.dart';

/// Default look for a subject / topic when the admin has not uploaded a photo of their own:
/// one icon + one colour pair per area, so every topic gets a crisp, matching badge (never a blurry stock photo).
class SubjectStyle {
  const SubjectStyle(this.icon, this.dark, this.light);
  final IconData icon;
  final Color dark;
  final Color light;
}

const _polity = SubjectStyle(Icons.account_balance_rounded, Color(0xFF3730A3), Color(0xFF6366F1));
const _economy = SubjectStyle(Icons.trending_up_rounded, Color(0xFF047857), Color(0xFF34D399));
const _geography = SubjectStyle(Icons.public_rounded, Color(0xFF0E7490), Color(0xFF22D3EE));
const _environment = SubjectStyle(Icons.eco_rounded, Color(0xFF3F6212), Color(0xFF84CC16));
const _history = SubjectStyle(Icons.museum_rounded, Color(0xFF9A3412), Color(0xFFFB923C));
const _science = SubjectStyle(Icons.science_rounded, Color(0xFF6D28D9), Color(0xFFA78BFA));
const _reasoning = SubjectStyle(Icons.psychology_rounded, Color(0xFFBE185D), Color(0xFFF472B6));
const _maths = SubjectStyle(Icons.calculate_rounded, Color(0xFFB45309), Color(0xFFFBBF24));
const _language = SubjectStyle(Icons.translate_rounded, Color(0xFF1D4ED8), Color(0xFF60A5FA));
const _currentAffairs = SubjectStyle(Icons.newspaper_rounded, Color(0xFFB91C1C), Color(0xFFF87171));
const _ethics = SubjectStyle(Icons.balance_rounded, Color(0xFF0F766E), Color(0xFF2DD4BF));
const _interview = SubjectStyle(Icons.record_voice_over_rounded, Color(0xFF7E22CE), Color(0xFFC084FC));
const _general = SubjectStyle(Icons.menu_book_rounded, Color(0xFFC2410C), Color(0xFFFB923C));

const _byPaper = {
  'PRELIMS_GS': _general,
  'CSAT': _reasoning,
  'GS1': _history,
  'GS2': _polity,
  'GS3': _economy,
  'GS4': _ethics,
  'ESSAY': _language,
  'GUJARATI': _language,
  'ENGLISH': _language,
  'INTERVIEW': _interview,
};

/// Order matters: the first matching rule wins (specific areas before broad ones).
final _rules = <(RegExp, SubjectStyle)>[
  (RegExp(r'current affairs|news|newspaper'), _currentAffairs),
  (RegExp(r'reasoning|mental ability|aptitude|logic|intelligence|puzzle|csat|comprehension'), _reasoning),
  (RegExp(r'math|numerical|arithmetic|quantitative|statistic|data interpretation|algebra'), _maths),
  (RegExp(r'gujarati|hindi|english|language|grammar|vocabulary|essay|writing|translation|precis'), _language),
  (RegExp(r'ethic|integrity|attitude|values|moral'), _ethics),
  (RegExp(r'interview|personality|daf'), _interview),
  (RegExp(r'polity|constitution|governance|government|panchayat|parliament|law|legal|administration|rights|laxmikanth'), _polity),
  (RegExp(r'econom|budget|financ|bank|trade|agricultur|industry|planning'), _economy),
  (RegExp(r'environment|ecology|biodiversity|climate change|forest|wildlife'), _environment),
  (RegExp(r'geograph|map|atlas|earth|climate|soil|river|disaster|resource'), _geography),
  (RegExp(r'science|tech|space|computer|digital|ict|health|physics|chemistry|biology'), _science),
  (RegExp(r'histor|cultur|heritage|ancient|medieval|modern india|archaeolog|\bart\b|architecture|freedom|independence|festival|folk'), _history),
];

/// Style for a subject / topic: keywords in the name first, then the paper code, then a neutral book badge.
SubjectStyle subjectStyleFor({String? paper, String? text}) {
  final name = (text ?? '').toLowerCase();
  if (name.isNotEmpty) {
    for (final (pattern, style) in _rules) {
      if (pattern.hasMatch(name)) return style;
    }
  }
  return _byPaper[paper] ?? _general;
}
