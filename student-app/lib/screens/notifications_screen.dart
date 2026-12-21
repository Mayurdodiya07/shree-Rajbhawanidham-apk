import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/brand.dart';

const _icons = {
  'notice': Icons.campaign, 'test': Icons.quiz, 'material': Icons.menu_book, 'fee': Icons.receipt_long,
  'live': Icons.live_tv, 'assignment': Icons.assignment, 'attendance': Icons.event_available, 'general': Icons.notifications,
};

/// Every notification sent to this student (also the ones that could not be pushed to the phone).
class NotificationsScreen extends StatelessWidget {
  const NotificationsScreen({super.key, this.onOpen});

  /// opens the screen a notification points at (same handler as a push tap)
  final void Function(Map<String, dynamic> data)? onOpen;

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: BrandAppBar(title: tr('notifications')),
        body: AsyncView<List<Map<String, dynamic>>>(
          load: () async => ((await Api.instance.get('/student/notifications', query: {'limit': 50}))['data'] as List).cast<Map<String, dynamic>>(),
          builder: (context, list) {
            if (list.isEmpty) return PageList(children: [Padding(padding: const EdgeInsets.symmetric(vertical: 40), child: EmptyNote(tr('notifNone')))]);
            return PageList(children: [
              for (final n in list)
                Card(
                  child: ListTile(
                    leading: CircleAvatar(backgroundColor: kPeachSoft, child: Icon(_icons[n['type']] ?? Icons.notifications, color: kBrand)),
                    title: Text(loc(n['title']), style: const TextStyle(fontWeight: FontWeight.w700)),
                    subtitle: Text([if (loc(n['body']).isNotEmpty) loc(n['body']), fmtDateTime(n['sentAt'] ?? n['createdAt'])].join('\n')),
                    isThreeLine: loc(n['body']).isNotEmpty,
                    onTap: onOpen == null || (n['data']?['route'] ?? '') == '' || n['data']?['route'] == 'notifications'
                        ? null
                        : () => onOpen!({'type': '${n['type']}', 'route': '${n['data']['route']}', 'id': '${n['data']['id'] ?? ''}'}),
                  ),
                ),
            ]);
          },
        ),
      );
}
