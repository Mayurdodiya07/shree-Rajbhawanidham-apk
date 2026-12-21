import 'package:flutter/material.dart';

import '../core/outbox.dart';
import 'search_screen.dart';
import 'package:flutter/services.dart';

import '../core/api.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';
import 'app_drawer.dart';
import 'home_screen.dart';
import 'launch_popup.dart';
import 'more_screen.dart';
import 'roadmap_screen.dart';
import 'study_screen.dart';
import 'tests_screen.dart';

class Shell extends StatefulWidget {
  const Shell({super.key});

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _index = 0;
  final _scaffoldKey = GlobalKey<ScaffoldState>();
  DateTime? _lastBack;

  /// Standard back flow: close the menu -> go back to Home from any other tab -> on Home, press back twice to exit.
  void _onBack() {
    if (_scaffoldKey.currentState?.isDrawerOpen ?? false) {
      _scaffoldKey.currentState!.closeDrawer();
      return;
    }
    if (_index != 0) {
      setState(() => _index = 0);
      return;
    }
    final now = DateTime.now();
    if (_lastBack != null &&
        now.difference(_lastBack!) < const Duration(seconds: 2)) {
      SystemNavigator.pop();
      return;
    }
    _lastBack = now;
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          content: Text(tr('pressBackExit')),
          duration: const Duration(seconds: 2),
        ),
      );
  }

  void _onTabRequest() {
    final i = Session.instance.tabRequest.value;
    if (i == null) return;
    Session.instance.tabRequest.value = null;
    if (mounted) setState(() => _index = i);
  }

  @override
  void initState() {
    super.initState();
    Session.instance.tabRequest.addListener(_onTabRequest);
    // admin's launch pop-up(s), once per app start, after the first frame so the home screen is already there
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) showLaunchPopups(context);
    });
  }

  @override
  void dispose() {
    Session.instance.tabRequest.removeListener(_onTabRequest);
    super.dispose();
  }

  Future<void> _openNotices() async {
    await Navigator.of(context)
        .push(MaterialPageRoute(builder: (_) => const NoticesPage()));
    // opening the notices marks them as read, so the bell badge clears
    Session.instance.unread.value = 0;
    Api.instance
        .post('/student/notices/seen')
        .catchError((_) => <String, dynamic>{});
  }

  @override
  Widget build(BuildContext context) {
    final pages = <Widget>[
      HomeScreen(onOpenTab: (i) => setState(() => _index = i)),
      const RoadmapScreen(),
      const TestsScreen(),
      const StudyScreen(),
      MoreScreen(onOpenTab: (i) => setState(() => _index = i)),
    ];
    return ListenableBuilder(
      listenable: Session.instance,
      builder: (context, _) {
        final titles = [
          tr('appName'),
          tr('nav_roadmap'),
          tr('nav_tests'),
          tr('nav_study'),
          tr('nav_more'),
        ];
        return PopScope(
          canPop: false,
          onPopInvokedWithResult: (didPop, _) {
            if (!didPop) _onBack();
          },
          child: Scaffold(
            key: _scaffoldKey,
            drawer: const AppDrawer(),
            appBar: BrandAppBar(
              title: titles[_index],
              showLogo: _index == 0,
              actions: [
                IconButton(
                  onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const SearchScreen())),
                  tooltip: tr('search'),
                  icon: const Icon(Icons.search_rounded),
                ),
                ValueListenableBuilder<int>(
                  valueListenable: Session.instance.unread,
                  builder: (_, unread, _) => IconButton(
                    onPressed: _openNotices,
                    tooltip: tr('notices'),
                    icon: Badge(
                      isLabelVisible: unread > 0,
                      label: Text(unread > 9 ? '9+' : '$unread'),
                      child: const Icon(Icons.notifications_none_rounded),
                    ),
                  ),
                ),
                const SizedBox(width: 4),
              ],
            ),
            body: Column(children: [
              // offline: pages show their last saved copy; writes made now are sent when the connection is back
              ValueListenableBuilder<bool>(
                valueListenable: Api.instance.online,
                builder: (context, online, _) => ListenableBuilder(
                  listenable: Outbox.instance,
                  builder: (context, _) {
                    final waiting = Outbox.instance.pending;
                    if (online && waiting == 0) return const SizedBox.shrink();
                    return Material(
                      color: online ? kTintAmber : kInk,
                      child: InkWell(
                        onTap: () => Outbox.instance.flush(),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                          child: Row(children: [
                            Icon(online ? Icons.cloud_upload_outlined : Icons.cloud_off_rounded, size: 16, color: online ? kInk : kCream),
                            const SizedBox(width: 8),
                            Expanded(child: Text(online ? tr('syncWaiting', {'n': '$waiting'}) : (waiting > 0 ? tr('offlineWaiting', {'n': '$waiting'}) : tr('offlineBanner')), style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w600, color: online ? kInk : kCream))),
                          ]),
                        ),
                      ),
                    );
                  },
                ),
              ),
              Expanded(child: IndexedStack(index: _index, children: pages)),
            ]),
            // tabs keep their state (IndexedStack); the bar is light: hairline border + soft shadow
            bottomNavigationBar: Container(
              decoration: BoxDecoration(
                color: kSurface,
                borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
                border: Border(top: BorderSide(color: kBorder)),
                boxShadow: [BoxShadow(color: Color(0x0FA94308), blurRadius: 12, offset: Offset(0, -2))],
              ),
              child: ClipRRect(
                borderRadius: const BorderRadius.vertical(top: Radius.circular(20)),
                child: NavigationBar(
                  animationDuration: const Duration(milliseconds: 350),
                  selectedIndex: _index,
                  onDestinationSelected: (i) => setState(() => _index = i),
                  destinations: [
                    NavigationDestination(
                      icon: const Icon(Icons.home_outlined),
                      selectedIcon: const Icon(Icons.home_rounded),
                      label: tr('nav_home'),
                    ),
                    NavigationDestination(
                      icon: const Icon(Icons.route_outlined),
                      selectedIcon: const Icon(Icons.route),
                      label: tr('nav_roadmap'),
                    ),
                    NavigationDestination(
                      icon: const Icon(Icons.quiz_outlined),
                      selectedIcon: const Icon(Icons.quiz),
                      label: tr('nav_tests'),
                    ),
                    NavigationDestination(
                      icon: const Icon(Icons.menu_book_outlined),
                      selectedIcon: const Icon(Icons.menu_book),
                      label: tr('nav_study'),
                    ),
                    NavigationDestination(
                      icon: const Icon(Icons.grid_view_outlined),
                      selectedIcon: const Icon(Icons.grid_view_rounded),
                      label: tr('nav_more'),
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}
