import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/format.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';
import '../widgets/linkified_text.dart';
import 'ai_tutor_screen.dart';
import 'current_affairs_screen.dart';
import 'downloads_screen.dart';
import 'live_screen.dart';
import 'more_screen.dart';
import 'reader_screen.dart';

/// Where a notice can send the student. Anything else (or "none") opens the full notice instead.
const noticeTargets = ['fees', 'tests', 'study', 'roadmap', 'current_affairs', 'events', 'ai_tutor'];

String noticeTargetName(String target) => tr('nt_$target');

/// Tap on a notice: go straight to the page it is about (e.g. Fees), or show the whole notice with all its links.
void openNotice(BuildContext context, Map<String, dynamic> n) {
  final target = '${n['target'] ?? 'none'}';
  if (!noticeTargets.contains(target)) {
    Navigator.of(context).push(MaterialPageRoute(builder: (_) => NoticeDetailScreen(notice: n)));
    return;
  }
  openNoticeTarget(context, target);
}

void openNoticeTarget(BuildContext context, String target) {
  final nav = Navigator.of(context);
  void push(Widget page) => nav.push(MaterialPageRoute(builder: (_) => page));
  void tab(int i) {
    // bottom-bar pages live in the shell, which is the first route: go back to it and switch tab
    nav.popUntil((r) => r.isFirst);
    Session.instance.tabRequest.value = i;
  }

  switch (target) {
    case 'fees':
      push(const FeesPage());
    case 'roadmap':
      tab(1);
    case 'tests':
      tab(2);
    case 'study':
      tab(3);
    case 'current_affairs':
      push(const CurrentAffairsScreen());
    case 'events':
      push(const EventsPage());
    case 'ai_tutor':
      push(const AiTutorScreen());
    case 'live':
      push(const LiveScreen());
    case 'downloads':
      push(const DownloadsScreen());
  }
}

/// The whole notice on its own page: full text with tappable links, and the attachment if there is one.
class NoticeDetailScreen extends StatelessWidget {
  const NoticeDetailScreen({super.key, required this.notice});
  final Map<String, dynamic> notice;

  @override
  Widget build(BuildContext context) {
    final n = notice;
    final title = loc(n['title']);
    final body = loc(n['body']);
    final attachment = '${n['attachmentUrl'] ?? ''}'.trim();
    final priority = '${n['priority'] ?? 'normal'}';
    return Scaffold(
      appBar: BrandAppBar(title: tr('notices')),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          Card(
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  if (priority != 'normal')
                    Container(
                      margin: const EdgeInsets.only(right: 8),
                      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                      decoration: BoxDecoration(color: priority == 'urgent' ? kTintRed : kTintAmber, borderRadius: BorderRadius.circular(10)),
                      child: Text(tr('priority_$priority').toUpperCase(), style: TextStyle(fontSize: 10.5, fontWeight: FontWeight.w800, color: priority == 'urgent' ? Colors.red : const Color(0xFFB45309))),
                    ),
                  Text(fmtDateTime(n['publishAt']), style: TextStyle(color: kMuted, fontSize: 12.5)),
                ]),
                const SizedBox(height: 10),
                Text(title, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800, height: 1.25)),
                if (body.isNotEmpty) ...[
                  const SizedBox(height: 14),
                  LinkifiedText(body, style: TextStyle(fontSize: 15.5, height: 1.55, color: kInk), readerTitle: title),
                ],
              ]),
            ),
          ),
          if (attachment.isNotEmpty) ...[
            const SizedBox(height: 12),
            OutlinedButton.icon(
              style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(48)),
              icon: const Icon(Icons.attach_file),
              label: Text(tr('openAttachment')),
              onPressed: () {
                final full = attachment.toLowerCase().startsWith('http') ? attachment : 'https://$attachment';
                // PDFs and files are better in the phone's own viewer; web pages open inside the app
                if (RegExp(r'\.(pdf|docx?|xlsx?|pptx?)(\?|$)', caseSensitive: false).hasMatch(full)) {
                  launchUrl(Uri.parse(full), mode: LaunchMode.externalApplication);
                } else {
                  Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReaderScreen(title: title, url: full)));
                }
              },
            ),
          ],
        ],
      ),
    );
  }
}
