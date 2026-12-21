import 'package:flutter/material.dart';

import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import 'server_dialog.dart';
import 'ui_kit.dart';

/// Loads data once, shows spinner / error with retry, supports pull-to-refresh.
class AsyncView<T> extends StatefulWidget {
  const AsyncView({super.key, required this.load, required this.builder});

  final Future<T> Function() load;
  final Widget Function(BuildContext context, T data) builder;

  @override
  State<AsyncView<T>> createState() => _AsyncViewState<T>();
}

class _AsyncViewState<T> extends State<AsyncView<T>> {
  late Future<T> _future = widget.load();

  Future<void> _reload() async {
    final f = widget.load();
    setState(() => _future = f);
    try {
      await f;
    } catch (_) {/* shown by the builder below */}
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder<T>(
      future: _future,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return const SkeletonList();
        }
        if (snap.hasError) {
          return Center(
            child: Padding(
              padding: const EdgeInsets.all(24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: 72,
                    height: 72,
                    decoration: BoxDecoration(color: kPeachSoft, shape: BoxShape.circle),
                    child: const Icon(Icons.cloud_off_rounded, size: 34, color: kOrange),
                  ),
                  const SizedBox(height: 14),
                  Text('${snap.error}', textAlign: TextAlign.center, style: TextStyle(color: kInk, fontSize: 15, fontWeight: FontWeight.w600)),
                  const SizedBox(height: 16),
                  OutlinedButton.icon(onPressed: _reload, style: OutlinedButton.styleFrom(minimumSize: const Size(180, 46)), icon: const Icon(Icons.refresh_rounded), label: Text(tr('tryAgain'))),
                  TextButton(
                    onPressed: () async {
                      if (await showServerDialog(context)) _reload();
                    },
                    child: const Text('Change server address'),
                  ),
                ],
              ),
            ),
          );
        }
        return RefreshIndicator(
          color: kBrand,
          onRefresh: _reload,
          child: ListenableBuilder(listenable: Session.instance, builder: (context, _) => widget.builder(context, snap.data as T)),
        );
      },
    );
  }
}

class SectionTitle extends StatelessWidget {
  const SectionTitle(this.text, {super.key, this.action});
  final String text;
  final Widget? action;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(2, 22, 2, 10),
        child: Row(
          children: [
            Expanded(child: Text(text, style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800, color: kInk, letterSpacing: -0.2))),
            ?action,
          ],
        ),
      );
}

class EmptyNote extends StatelessWidget {
  const EmptyNote(this.text, {super.key});
  final String text;

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.symmetric(vertical: 24, horizontal: 16),
        child: Center(
          child: Column(mainAxisSize: MainAxisSize.min, children: [
            const Icon(Icons.inbox_outlined, size: 30, color: Color(0xFFD9C4AE)),
            const SizedBox(height: 8),
            Text(text, textAlign: TextAlign.center, style: TextStyle(color: kMuted, fontSize: 14)),
          ]),
        ),
      );
}

/// Scrollable page body that still allows pull-to-refresh when content is short.
class PageList extends StatelessWidget {
  const PageList({super.key, required this.children});
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(kGap, 8, kGap, 28),
        children: children,
      );
}
