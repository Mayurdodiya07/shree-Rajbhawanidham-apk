import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';

/// Opens a newspaper / article / video / book page inside the app (no jump to Chrome).
class ReaderScreen extends StatefulWidget {
  const ReaderScreen({super.key, required this.title, required this.url});
  final String title;
  final String url;

  @override
  State<ReaderScreen> createState() => _ReaderScreenState();
}

class _ReaderScreenState extends State<ReaderScreen> {
  late final WebViewController _c;
  int _progress = 0;

  @override
  void initState() {
    super.initState();
    _c = WebViewController()
      ..setJavaScriptMode(JavaScriptMode.unrestricted)
      ..setNavigationDelegate(NavigationDelegate(
        onProgress: (p) {
          if (mounted) setState(() => _progress = p);
        },
        // app-store / intent links make no sense inside the page; normal pages load in place
        onNavigationRequest: (r) => r.url.startsWith('http') ? NavigationDecision.navigate : NavigationDecision.prevent,
      ))
      ..loadRequest(Uri.parse(widget.url));
  }

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: false,
        onPopInvokedWithResult: (didPop, _) async {
          if (didPop) return;
          if (await _c.canGoBack()) {
            await _c.goBack();
          } else if (context.mounted) {
            Navigator.of(context).pop();
          }
        },
        child: Scaffold(
          appBar: BrandAppBar(
            title: widget.title,
            actions: [
              PopupMenuButton<String>(
                onSelected: (v) {
                  if (v == 'reload') _c.reload();
                  if (v == 'browser') launchUrl(Uri.parse(widget.url), mode: LaunchMode.externalApplication);
                },
                itemBuilder: (_) => [
                  PopupMenuItem(value: 'reload', child: Text(tr('reload'))),
                  PopupMenuItem(value: 'browser', child: Text(tr('openInBrowser'))),
                ],
              ),
            ],
          ),
          body: Column(children: [
            if (_progress > 0 && _progress < 100) LinearProgressIndicator(value: _progress / 100, minHeight: 2, color: kOrange),
            Expanded(child: WebViewWidget(controller: _c)),
          ]),
        ),
      );
}
