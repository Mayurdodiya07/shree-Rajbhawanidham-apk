import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../core/i18n.dart';
import '../core/prefs.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';

/// Offline calculator: arithmetic, percentage, square root, power, scientific functions, memory of past results.
/// Also used as a bottom sheet inside a test, but only when staff switched the calculator on for that test.
class CalculatorScreen extends StatelessWidget {
  const CalculatorScreen({super.key});

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('calculator')),
        body: const SafeArea(top: false, child: CalculatorPad()),
      );
}

/// Opens the calculator over a test (no history is kept for test use).
Future<void> showTestCalculator(BuildContext context) => showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => SizedBox(height: MediaQuery.sizeOf(ctx).height * 0.72, child: const CalculatorPad(inTest: true)),
    );

class CalculatorPad extends StatefulWidget {
  const CalculatorPad({super.key, this.inTest = false});
  final bool inTest;

  @override
  State<CalculatorPad> createState() => _CalculatorPadState();
}

class _CalculatorPadState extends State<CalculatorPad> {
  String _expr = '';
  String _result = '';
  bool _sci = false;
  bool _deg = true;
  bool _justEvaluated = false;

  void _tap(String k) {
    HapticFeedback.selectionClick();
    setState(() {
      switch (k) {
        case 'C':
          _expr = '';
          _result = '';
        case '⌫':
          if (_expr.isNotEmpty) _expr = _expr.substring(0, _expr.length - 1);
        case '=':
          _evaluate(commit: true);
          return;
        case '±':
          _expr = _expr.isEmpty ? '-' : '-($_expr)';
        default:
          if (_justEvaluated && RegExp(r'^[0-9.(πe]$|^√|^sin|^cos|^tan|^log|^ln').hasMatch(k)) _expr = '';
          _expr += k;
      }
      _justEvaluated = false;
      _evaluate();
    });
  }

  void _evaluate({bool commit = false}) {
    if (_expr.trim().isEmpty) {
      _result = '';
      return;
    }
    try {
      final v = _Parser(_expr, degrees: _deg).parse();
      final text = _fmt(v);
      if (commit) {
        if (!widget.inTest) AppPrefs.instance.addCalc('$_expr = $text');
        _expr = text;
        _result = '';
        _justEvaluated = true;
      } else {
        _result = text;
      }
    } catch (_) {
      if (commit) _result = tr('calcError');
    }
    if (commit) setState(() {});
  }

  String _fmt(double v) {
    if (v.isNaN || v.isInfinite) throw const FormatException('bad');
    if (v == v.roundToDouble() && v.abs() < 1e15) return v.toInt().toString();
    final s = v.toStringAsPrecision(12);
    return s.contains('e') ? s : s.replaceFirst(RegExp(r'0+$'), '').replaceFirst(RegExp(r'\.$'), '');
  }

  Widget _key(String label, {String? value, Color? bg, Color? fg, int flex = 1}) => Expanded(
        flex: flex,
        child: Padding(
          padding: const EdgeInsets.all(4),
          child: Material(
            color: bg ?? kSurface,
            borderRadius: BorderRadius.circular(16),
            child: InkWell(
              borderRadius: BorderRadius.circular(16),
              onTap: () => _tap(value ?? label),
              child: Container(
                alignment: Alignment.center,
                decoration: BoxDecoration(borderRadius: BorderRadius.circular(16), border: Border.all(color: kBorder)),
                child: FittedBox(child: Padding(padding: const EdgeInsets.all(6), child: Text(label, style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: fg ?? kInk)))),
              ),
            ),
          ),
        ),
      );

  Widget _row(List<Widget> keys) => Expanded(child: Row(crossAxisAlignment: CrossAxisAlignment.stretch, children: keys));

  void _showHistory() {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => ListenableBuilder(
        listenable: AppPrefs.instance,
        builder: (ctx, _) {
          final h = AppPrefs.instance.calcHistory;
          return SafeArea(
            child: Column(mainAxisSize: MainAxisSize.min, children: [
              ListTile(
                title: Text(tr('calcHistory'), style: const TextStyle(fontWeight: FontWeight.w800)),
                trailing: h.isEmpty ? null : TextButton(onPressed: AppPrefs.instance.clearCalc, child: Text(tr('clear'))),
              ),
              if (h.isEmpty) Padding(padding: const EdgeInsets.all(24), child: Text(tr('calcNoHistory'), style: TextStyle(color: kMuted))),
              Flexible(
                child: ListView(shrinkWrap: true, children: [
                  for (final line in h)
                    ListTile(
                      dense: true,
                      title: Text(line, textAlign: TextAlign.right, style: const TextStyle(fontSize: 16, fontFeatures: [FontFeature.tabularFigures()])),
                      onTap: () {
                        setState(() {
                          _expr = line.split(' = ').last;
                          _evaluate();
                        });
                        Navigator.pop(ctx);
                      },
                    ),
                ]),
              ),
            ]),
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final op = kPeachSoft;
    return Column(children: [
      Expanded(
        flex: 3,
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.fromLTRB(20, 8, 20, 12),
          child: Column(crossAxisAlignment: CrossAxisAlignment.end, mainAxisAlignment: MainAxisAlignment.end, children: [
            Row(children: [
              ChoiceChip(label: Text(tr('calcScientific')), selected: _sci, onSelected: (v) => setState(() => _sci = v)),
              const SizedBox(width: 8),
              if (_sci) ChoiceChip(label: Text(_deg ? 'DEG' : 'RAD'), selected: true, onSelected: (_) => setState(() {
                    _deg = !_deg;
                    _evaluate();
                  })),
              const Spacer(),
              if (!widget.inTest) IconButton(tooltip: tr('calcHistory'), onPressed: _showHistory, icon: const Icon(Icons.history_rounded)),
            ]),
            const Spacer(),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              reverse: true,
              child: Text(_expr.isEmpty ? '0' : _expr, style: TextStyle(fontSize: 34, fontWeight: FontWeight.w600, color: kInk, fontFeatures: const [FontFeature.tabularFigures()])),
            ),
            const SizedBox(height: 4),
            Text(_result.isEmpty ? ' ' : '= $_result', style: TextStyle(fontSize: 22, color: _result == tr('calcError') ? kError : kMuted, fontFeatures: const [FontFeature.tabularFigures()])),
          ]),
        ),
      ),
      Expanded(
        flex: _sci ? 8 : 6,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(8, 0, 8, 8),
          child: Column(children: [
            if (_sci) ...[
              _row([_key('sin', value: 'sin(', bg: op), _key('cos', value: 'cos(', bg: op), _key('tan', value: 'tan(', bg: op), _key('ln', value: 'ln(', bg: op), _key('log', value: 'log(', bg: op)]),
              _row([_key('xʸ', value: '^', bg: op), _key('x²', value: '^2', bg: op), _key('π', bg: op), _key('e', bg: op), _key('!', bg: op)]),
            ],
            _row([_key('C', bg: kTintRed, fg: kError), _key('(', bg: op), _key(')', bg: op), _key('%', bg: op), _key('÷', value: '/', bg: op, fg: kBrandText)]),
            _row([_key('7'), _key('8'), _key('9'), _key('√', value: '√(', bg: op), _key('×', value: '*', bg: op, fg: kBrandText)]),
            _row([_key('4'), _key('5'), _key('6'), _key('xʸ', value: '^', bg: op), _key('−', value: '-', bg: op, fg: kBrandText)]),
            _row([_key('1'), _key('2'), _key('3'), _key('±', bg: op), _key('+', bg: op, fg: kBrandText)]),
            _row([_key('0', flex: 2), _key('.'), _key('⌫', bg: op), _key('=', bg: kOrange, fg: Colors.white)]),
          ]),
        ),
      ),
    ]);
  }
}

/// Small recursive-descent parser: + - * / ^ % ! √ sin cos tan ln log π e, brackets and implied multiplication.
/// No `eval`, no code execution.
class _Parser {
  _Parser(String src, {required this.degrees}) : s = src.replaceAll(' ', '');
  final String s;
  final bool degrees;
  int i = 0;

  double parse() {
    final v = _expr();
    if (i < s.length) throw const FormatException('unexpected');
    return v;
  }

  bool _eat(String c) {
    if (s.startsWith(c, i)) {
      i += c.length;
      return true;
    }
    return false;
  }

  double _expr() {
    var v = _term();
    for (;;) {
      if (_eat('+')) {
        v += _term();
      } else if (_eat('-')) {
        v -= _term();
      } else {
        return v;
      }
    }
  }

  double _term() {
    var v = _factor();
    for (;;) {
      if (_eat('*')) {
        v *= _factor();
      } else if (_eat('/')) {
        final d = _factor();
        if (d == 0) throw const FormatException('div0');
        v /= d;
      } else if (i < s.length && RegExp(r'[0-9(πe√sctl]').hasMatch(s[i])) {
        v *= _factor(); // 2π, 3(4), 2√9
      } else {
        return v;
      }
    }
  }

  double _factor() {
    if (_eat('-')) return -_factor();
    if (_eat('+')) return _factor();
    var base = _postfix();
    if (_eat('^')) return math.pow(base, _factor()).toDouble(); // right associative
    return base;
  }

  double _postfix() {
    var v = _primary();
    for (;;) {
      if (_eat('%')) {
        v = v / 100;
      } else if (_eat('!')) {
        if (v < 0 || v != v.roundToDouble() || v > 170) throw const FormatException('fact');
        var r = 1.0;
        for (var k = 2; k <= v; k++) {
          r *= k;
        }
        v = r;
      } else {
        return v;
      }
    }
  }

  double _arg() {
    final v = _expr();
    _eat(')'); // tolerate a missing closing bracket at the end
    return v;
  }

  double _rad(double x) => degrees ? x * math.pi / 180 : x;

  double _primary() {
    if (_eat('(')) return _arg();
    if (_eat('√(')) {
      final v = _arg();
      if (v < 0) throw const FormatException('sqrt');
      return math.sqrt(v);
    }
    if (_eat('√')) return math.sqrt(_postfix());
    if (_eat('sin(')) return _clean(math.sin(_rad(_arg())));
    if (_eat('cos(')) return _clean(math.cos(_rad(_arg())));
    if (_eat('tan(')) return _clean(math.tan(_rad(_arg())));
    if (_eat('ln(')) return math.log(_arg());
    if (_eat('log(')) return math.log(_arg()) / math.ln10;
    if (_eat('π')) return math.pi;
    if (_eat('e')) return math.e;
    final m = RegExp(r'\d*\.?\d+|\d+\.').matchAsPrefix(s, i);
    if (m == null) throw const FormatException('number');
    i = m.end;
    return double.parse(m.group(0)!);
  }

  /// sin(180) = 1.2e-16 -> 0
  double _clean(double v) => v.abs() < 1e-12 ? 0 : v;
}
