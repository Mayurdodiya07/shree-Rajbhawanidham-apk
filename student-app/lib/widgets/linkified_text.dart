import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../core/theme.dart';
import '../screens/reader_screen.dart';

final _urlPattern = RegExp(r'(https?://[^\s<>"]+|www\.[^\s<>"]+)', caseSensitive: false);

/// Text where web links are tappable and open inside the app (no copy-paste into Chrome needed).
class LinkifiedText extends StatefulWidget {
  const LinkifiedText(this.text, {super.key, this.style, this.readerTitle = ''});
  final String text;
  final TextStyle? style;
  final String readerTitle;

  @override
  State<LinkifiedText> createState() => _LinkifiedTextState();
}

class _LinkifiedTextState extends State<LinkifiedText> {
  final List<TapGestureRecognizer> _taps = [];

  void _disposeTaps() {
    for (final t in _taps) {
      t.dispose();
    }
    _taps.clear();
  }

  @override
  void dispose() {
    _disposeTaps();
    super.dispose();
  }

  void _open(String url) {
    final full = url.toLowerCase().startsWith('http') ? url : 'https://$url';
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReaderScreen(title: widget.readerTitle, url: full)));
  }

  @override
  Widget build(BuildContext context) {
    _disposeTaps();
    final spans = <InlineSpan>[];
    var last = 0;
    for (final m in _urlPattern.allMatches(widget.text)) {
      var url = m.group(0)!;
      // a full stop / comma / bracket right after a link belongs to the sentence, not the link
      while (url.isNotEmpty && '.,;:!?)]}'.contains(url[url.length - 1])) {
        url = url.substring(0, url.length - 1);
      }
      if (m.start > last) spans.add(TextSpan(text: widget.text.substring(last, m.start)));
      final tap = TapGestureRecognizer()..onTap = () => _open(url);
      _taps.add(tap);
      spans.add(TextSpan(text: url, recognizer: tap, style: const TextStyle(color: kOrange, decoration: TextDecoration.underline, fontWeight: FontWeight.w600)));
      last = m.start + url.length;
    }
    if (last < widget.text.length) spans.add(TextSpan(text: widget.text.substring(last)));
    return Text.rich(TextSpan(style: widget.style ?? DefaultTextStyle.of(context).style, children: spans));
  }
}
