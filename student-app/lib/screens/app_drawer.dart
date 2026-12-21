import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/avatar.dart';
import 'current_affairs_screen.dart';
import 'downloads_screen.dart';
import 'live_screen.dart';
import 'more_screen.dart';

Map<String, dynamic>? _info; // app-info (social links, share text), cached after the first open

/// Side menu opened from the hamburger icon: quick access to every section, share, sign out and the institute's social links.
class AppDrawer extends StatefulWidget {
  const AppDrawer({super.key});

  @override
  State<AppDrawer> createState() => _AppDrawerState();
}

class _AppDrawerState extends State<AppDrawer> {
  @override
  void initState() {
    super.initState();
    if (_info == null) {
      Api.instance.get('/student/app-info').then((r) {
        if (mounted) setState(() => _info = (r['data'] as Map).cast<String, dynamic>());
      }).catchError((_) {});
    }
  }

  /// Closes the menu, then runs [go] with the navigator that sits under it.
  void _go(void Function(BuildContext) go) {
    final nav = Navigator.of(context);
    nav.pop();
    go(nav.context);
  }

  void _push(Widget page) => _go((c) => Navigator.of(c).push(MaterialPageRoute(builder: (_) => page)));
  void _tab(int i) => _go((_) => Session.instance.tabRequest.value = i);

  Future<void> _share() async {
    final text = ('${_info?['shareText'] ?? ''}').trim();
    Navigator.of(context).pop();
    await SharePlus.instance.share(ShareParams(text: text.isEmpty ? tr('shareDefault') : text));
  }

  Future<void> _signOut() async {
    final nav = Navigator.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(tr('signOutQ')),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('cancel'))),
          TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('signOut'), style: const TextStyle(color: Colors.red))),
        ],
      ),
    );
    if (ok == true) {
      nav.pop();
      await Session.instance.logout();
    }
  }

  Future<void> _open(String url) async {
    final full = url.toLowerCase().startsWith('http') ? url : 'https://$url';
    await launchUrl(Uri.parse(full), mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    final socials = <(IconData, String)>[
      (Icons.send_rounded, '${_info?['socialTelegram'] ?? ''}'),
      (Icons.chat_rounded, '${_info?['socialWhatsapp'] ?? ''}'),
      (Icons.play_circle_outline_rounded, '${_info?['socialYoutube'] ?? ''}'),
      (Icons.camera_alt_outlined, '${_info?['socialInstagram'] ?? ''}'),
      (Icons.language_rounded, '${_info?['socialWebsite'] ?? ''}'),
    ].where((e) => e.$2.trim().isNotEmpty).toList();

    return Drawer(
      backgroundColor: kSurface,
      child: SafeArea(
        child: Column(children: [
          ListenableBuilder(
            listenable: s,
            builder: (context, _) => Container(
              width: double.infinity,
              padding: const EdgeInsets.fromLTRB(18, 18, 18, 14),
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: kTintSlate))),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                const StudentAvatar(radius: 32),
                const SizedBox(height: 12),
                Text(s.name, style: TextStyle(fontSize: 19, fontWeight: FontWeight.w800, color: kInk)),
                if ('${s.user?['rollNo'] ?? ''}'.isNotEmpty) Text('${s.user?['rollNo']}', style: TextStyle(color: kMuted, fontSize: 13)),
              ]),
            ),
          ),
          Expanded(
            child: ListView(padding: const EdgeInsets.symmetric(vertical: 6), children: [
              _Item(Icons.home_outlined, const Color(0xFFEA580C), tr('nav_home'), () => _tab(0)),
              _Item(Icons.live_tv_outlined, const Color(0xFFDC2626), tr('liveClasses'), () => _push(const LiveScreen())),
              _Item(Icons.download_for_offline_outlined, const Color(0xFF0D9488), tr('downloads'), () => _push(const DownloadsScreen())),
              _Item(Icons.menu_book_outlined, const Color(0xFF7C3AED), tr('nav_study'), () => _tab(3)),
              _Item(Icons.quiz_outlined, const Color(0xFF2563EB), tr('nav_tests'), () => _tab(2)),
              _Item(Icons.route_outlined, const Color(0xFF059669), tr('nav_roadmap'), () => _tab(1)),
              _Item(Icons.newspaper_outlined, const Color(0xFFDC2626), tr('currentAffairs'), () => _push(const CurrentAffairsScreen())),
              _Item(Icons.account_balance_wallet_outlined, const Color(0xFFD97706), tr('myFees'), () => _push(const FeesPage())),
              _Item(Icons.campaign_outlined, const Color(0xFFEA580C), tr('notices'), () => _push(const NoticesPage())),
              _Item(Icons.grid_view_outlined, kMuted, tr('nav_more'), () => _tab(4)),
              _Item(Icons.share_outlined, const Color(0xFF2563EB), tr('shareApp'), _share),
              _Item(Icons.logout_rounded, Colors.red, tr('signOut'), _signOut, red: true),
            ]),
          ),
          if (socials.isNotEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.fromLTRB(18, 12, 18, 14),
              decoration: BoxDecoration(border: Border(top: BorderSide(color: kTintSlate))),
              child: Column(children: [
                Text(tr('followUs'), style: TextStyle(fontWeight: FontWeight.w800, color: kInk)),
                const SizedBox(height: 8),
                Wrap(spacing: 14, children: [
                  for (final e in socials) IconButton(onPressed: () => _open(e.$2), icon: Icon(e.$1, color: kInk, size: 26)),
                ]),
              ]),
            ),
        ]),
      ),
    );
  }
}

class _Item extends StatelessWidget {
  const _Item(this.icon, this.color, this.label, this.onTap, {this.red = false});
  final IconData icon;
  final Color color;
  final String label;
  final VoidCallback onTap;
  final bool red;

  @override
  Widget build(BuildContext context) => ListTile(
        dense: true,
        contentPadding: const EdgeInsets.symmetric(horizontal: 16),
        leading: Container(
          width: 38,
          height: 38,
          decoration: BoxDecoration(color: color.withValues(alpha: 0.13), borderRadius: BorderRadius.circular(11)),
          child: Icon(icon, color: color, size: 22),
        ),
        title: Text(label, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5, color: red ? Colors.red : kInk)),
        onTap: onTap,
      );
}
