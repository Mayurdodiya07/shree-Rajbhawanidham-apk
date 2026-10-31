/// Default pictures for subjects / topics, used when the admin has not uploaded a photo of their own.
/// Matches on the paper code first, then on keywords in the subject / topic name.
const _geography = 'assets/subjects/geography.jpg';
const _polity = 'assets/subjects/polity.jpg';
const _economy = 'assets/subjects/economy.jpg';
const _currentAffairs = 'assets/subjects/current_affairs.jpg';
const _history = 'assets/subjects/history.jpg';

const _byPaper = {
  'PRELIMS_GS': _geography,
  'GS1': _history,
  'GS2': _polity,
  'GS3': _economy,
};

/// Order matters: the first matching rule wins.
final _rules = <(RegExp, String)>[
  (RegExp(r'current affairs|news'), _currentAffairs),
  (RegExp(r'polity|constitution|governance|government|panchayat|parliament|laxmikanth'), _polity),
  (RegExp(r'econom|budget|financ|science|tech'), _economy),
  (RegExp(r'geograph|environment|climate|map|atlas'), _geography),
  (RegExp(r'histor|cultur|heritage|ancient|medieval|modern india|archaeolog|\bart\b'), _history),
];

/// Asset path of the default picture, or null when nothing fits (the caller shows an icon instead).
String? defaultSubjectImage({String? paper, String? text}) {
  final name = (text ?? '').toLowerCase();
  if (name.isNotEmpty) {
    for (final (pattern, asset) in _rules) {
      if (pattern.hasMatch(name)) return asset;
    }
  }
  return paper == null ? null : _byPaper[paper];
}
