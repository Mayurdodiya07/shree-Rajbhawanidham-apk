import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../widgets/brand.dart';
import 'home_screen.dart';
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

  Future<void> _openNotices() async {
    await Navigator.of(context).push(MaterialPageRoute(builder: (_) => const NoticesPage()));
    // opening the notices marks them as read, so the bell badge clears
    Session.instance.unread.value = 0;
    Api.instance.post('/student/notices/seen').catchError((_) => <String, dynamic>{});
  }

  @override
  Widget build(BuildContext context) {
    final pages = <Widget>[
      HomeScreen(onOpenTab: (i) => setState(() => _index = i)),
      const RoadmapScreen(),
      const TestsScreen(),
      const StudyScreen(),
      const MoreScreen(),
    ];
    return ListenableBuilder(
      listenable: Session.instance,
      builder: (context, _) {
        final titles = [tr('appName'), tr('nav_roadmap'), tr('nav_tests'), tr('nav_study'), tr('nav_more')];
        return Scaffold(
          appBar: BrandAppBar(
            title: titles[_index],
            showLogo: _index == 0,
            actions: [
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
          body: IndexedStack(index: _index, children: pages),
          bottomNavigationBar: NavigationBar(
            selectedIndex: _index,
            onDestinationSelected: (i) => setState(() => _index = i),
            destinations: [
              NavigationDestination(icon: const Icon(Icons.home_outlined), selectedIcon: const Icon(Icons.home_rounded), label: tr('nav_home')),
              NavigationDestination(icon: const Icon(Icons.route_outlined), selectedIcon: const Icon(Icons.route), label: tr('nav_roadmap')),
              NavigationDestination(icon: const Icon(Icons.quiz_outlined), selectedIcon: const Icon(Icons.quiz), label: tr('nav_tests')),
              NavigationDestination(icon: const Icon(Icons.menu_book_outlined), selectedIcon: const Icon(Icons.menu_book), label: tr('nav_study')),
              NavigationDestination(icon: const Icon(Icons.grid_view_outlined), selectedIcon: const Icon(Icons.grid_view_rounded), label: tr('nav_more')),
            ],
          ),
        );
      },
    );
  }
}
