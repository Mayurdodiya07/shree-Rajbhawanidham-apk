import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';

const _tone = {'present': Color(0xFF059669), 'absent': Color(0xFFDC2626), 'leave': Color(0xFFD97706)};

/// The student's own attendance: month summary, overall percentage and day-by-day list.
class AttendanceScreen extends StatefulWidget {
  const AttendanceScreen({super.key});

  @override
  State<AttendanceScreen> createState() => _AttendanceScreenState();
}

class _AttendanceScreenState extends State<AttendanceScreen> {
  String? _month; // YYYY-MM; null = current month

  Future<Map<String, dynamic>> _load() async =>
      (await Api.instance.get('/student/attendance', query: _month == null ? null : {'month': _month}))['data'] as Map<String, dynamic>;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('attendance')),
        body: AsyncView<Map<String, dynamic>>(
          key: ValueKey(_month),
          load: _load,
          builder: (context, d) {
            final overall = d['overall'] as Map<String, dynamic>;
            final month = d['monthSummary'] as Map<String, dynamic>;
            final days = (d['days'] as List).cast<Map<String, dynamic>>();
            final months = (d['months'] as List).cast<String>();
            final current = d['month'] as String;
            if ((overall['days'] as num) == 0) {
              return PageList(children: [Padding(padding: const EdgeInsets.symmetric(vertical: 40), child: EmptyNote(tr('attNoData')))]);
            }
            final pct = overall['percentage'] as num?;
            return PageList(children: [
              Row(children: [
                Expanded(child: _Summary(title: tr('attThisMonth'), s: month)),
                const SizedBox(width: 10),
                Expanded(child: _Summary(title: tr('attOverall'), s: overall)),
              ]),
              if (pct != null && pct < 75)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Card(color: kTintRed, child: ListTile(leading: const Icon(Icons.warning_amber, color: Color(0xFFDC2626)), title: Text(tr('attLow')))),
                ),
              if (months.length > 1) ...[
                const SizedBox(height: 14),
                SizedBox(
                  height: 38,
                  child: ListView(scrollDirection: Axis.horizontal, children: [
                    for (final m in {current, ...months})
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ChoiceChip(label: Text(_monthLabel(m)), selected: m == current, onSelected: (_) => setState(() => _month = m)),
                      ),
                  ]),
                ),
              ],
              SectionTitle(_monthLabel(current)),
              if (days.isEmpty) EmptyNote(tr('attNoMonth')),
              for (final day in days)
                Card(
                  child: ListTile(
                    leading: CircleAvatar(
                      backgroundColor: (_tone[day['status']] ?? kMuted).withValues(alpha: 0.12),
                      child: Text(tr('att_${day['status']}').characters.first, style: TextStyle(color: _tone[day['status']] ?? kMuted, fontWeight: FontWeight.w800)),
                    ),
                    title: Text(fmtDate(day['date'])),
                    subtitle: (day['note'] ?? '').toString().isEmpty ? null : Text('${day['note']}'),
                    trailing: Text(tr('att_${day['status']}'), style: TextStyle(color: _tone[day['status']] ?? kMuted, fontWeight: FontWeight.w700)),
                  ),
                ),
            ]);
          },
        ),
      );

  static String _monthLabel(String ym) {
    final p = ym.split('-');
    if (p.length != 2) return ym;
    return fmtDate('$ym-01').replaceFirst(RegExp(r'^\d{1,2}\s'), '');
  }
}

class _Summary extends StatelessWidget {
  const _Summary({required this.title, required this.s});
  final String title;
  final Map<String, dynamic> s;

  @override
  Widget build(BuildContext context) {
    final pct = s['percentage'] as num?;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(title, style: TextStyle(color: kMuted, fontSize: 12.5)),
          const SizedBox(height: 4),
          Text(pct == null ? '—' : '${fmtNum(pct)}%', style: TextStyle(fontSize: 24, fontWeight: FontWeight.w800, color: pct != null && pct < 75 ? const Color(0xFFDC2626) : kInk)),
          const SizedBox(height: 4),
          Text(tr('attDays', {'n': '${s['days']}'}), style: TextStyle(color: kMuted, fontSize: 12)),
          const SizedBox(height: 6),
          Wrap(spacing: 8, children: [
            for (final k in ['present', 'absent', 'leave'])
              Text('${tr('att_$k')} ${s[k]}', style: TextStyle(fontSize: 12, color: _tone[k], fontWeight: FontWeight.w600)),
          ]),
        ]),
      ),
    );
  }
}
