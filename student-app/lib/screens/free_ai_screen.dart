import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';
import 'package:webview_flutter/webview_flutter.dart';
import 'package:webview_flutter_android/webview_flutter_android.dart';

import '../core/ai_web.dart';
import '../core/api.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';

// A normal Chrome-on-Android identity. Google and OpenAI serve their regular login pages to this,
// and refuse the default "wv" WebView identity.
const _kUserAgent =
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

class _Site {
  const _Site(this.key, this.name, this.url, this.icon, this.color);
  final String key;
  final String name;
  final String url;
  final IconData icon;
  final Color color;
}

const _sites = [
  _Site('chatgpt', 'ChatGPT', 'https://chatgpt.com/', Icons.chat_bubble, Color(0xFF10A37F)),
  _Site('gemini', 'Gemini', 'https://gemini.google.com/app', Icons.auto_awesome, Color(0xFF4285F4)),
];

/// The free ChatGPT / Gemini websites inside the app. Each student signs in with their own e-mail,
/// exactly as in Chrome; the login is wiped when they sign out of the app.
class FreeAiScreen extends StatefulWidget {
  const FreeAiScreen({super.key});

  @override
  State<FreeAiScreen> createState() => _FreeAiScreenState();
}

class _FreeAiScreenState extends State<FreeAiScreen> {
  int _tab = 0;
  final Map<int, WebViewController> _controllers = {};
  final Map<int, int> _progress = {};
  final _email = TextEditingController();
  bool _saving = false;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  WebViewController _controller(int i) => _controllers.putIfAbsent(i, () {
        final c = WebViewController()
          ..setJavaScriptMode(JavaScriptMode.unrestricted)
          ..setUserAgent(_kUserAgent)
          ..setNavigationDelegate(NavigationDelegate(
            onProgress: (p) {
              if (mounted) setState(() => _progress[i] = p);
            },
            // app-store / intent links make no sense inside the page; everything else loads normally
            onNavigationRequest: (r) => r.url.startsWith('http') ? NavigationDecision.navigate : NavigationDecision.prevent,
          ))
          ..loadRequest(Uri.parse(_sites[i].url));
        final p = c.platform;
        if (p is AndroidWebViewController) {
          // lets "attach a photo / file" work inside the chat
          p.setOnShowFileSelector((params) async {
            final res = await FilePicker.pickFiles();
            return [for (final f in res) if (f.path != null) Uri.file(f.path!).toString()];
          });
        }
        return c;
      });

  String get _mail => (Session.instance.user?['email'] ?? '').toString();

  Future<void> _saveEmail() async {
    final v = _email.text.trim().toLowerCase();
    if (!RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(v)) {
      _snack(tr('enterValidEmail'));
      return;
    }
    setState(() => _saving = true);
    try {
      final res = await Api.instance.put('/auth/profile', {'email': v});
      await Session.instance.updateUser(res['data'] as Map<String, dynamic>);
      _snack(tr('emailSaved'));
    } on ApiException catch (e) {
      _snack(e.message);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  void _snack(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  Widget _emailCard() => ListenableBuilder(
        listenable: Session.instance,
        builder: (context, _) {
          final has = _mail.isNotEmpty;
          return Card(
            margin: const EdgeInsets.fromLTRB(12, 8, 12, 4),
            child: Padding(
              padding: const EdgeInsets.fromLTRB(14, 10, 8, 10),
              child: has
                  ? Row(children: [
                      const Icon(Icons.alternate_email, color: kOrange, size: 20),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(tr('signInWithEmail'), style: TextStyle(fontSize: 11.5, color: kMuted)),
                          Text(_mail, maxLines: 1, overflow: TextOverflow.ellipsis, style: const TextStyle(fontWeight: FontWeight.w700)),
                        ]),
                      ),
                      IconButton(
                        tooltip: tr('copy'),
                        icon: const Icon(Icons.copy, size: 20),
                        onPressed: () {
                          Clipboard.setData(ClipboardData(text: _mail));
                          _snack(tr('copied'));
                        },
                      ),
                    ])
                  : Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Text(tr('addEmailForAi'), style: const TextStyle(fontWeight: FontWeight.w700)),
                      const SizedBox(height: 8),
                      Row(children: [
                        Expanded(
                          child: TextField(
                            controller: _email,
                            keyboardType: TextInputType.emailAddress,
                            autocorrect: false,
                            decoration: InputDecoration(isDense: true, hintText: 'name@gmail.com', prefixIcon: const Icon(Icons.alternate_email, size: 20)),
                          ),
                        ),
                        const SizedBox(width: 8),
                        FilledButton(
                          onPressed: _saving ? null : _saveEmail,
                          child: _saving ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : Text(tr('save')),
                        ),
                      ]),
                    ]),
            ),
          );
        },
      );

  Widget _chips() => Padding(
        padding: const EdgeInsets.fromLTRB(12, 4, 12, 6),
        child: Row(children: [
          for (var i = 0; i < _sites.length; i++) ...[
            if (i > 0) const SizedBox(width: 8),
            Expanded(
              child: ChoiceChip(
                showCheckmark: false,
                selected: _tab == i,
                selectedColor: _sites[i].color.withValues(alpha: 0.15),
                avatar: Icon(_sites[i].icon, size: 18, color: _sites[i].color),
                label: SizedBox(width: double.infinity, child: Text(_sites[i].name, textAlign: TextAlign.center, style: const TextStyle(fontWeight: FontWeight.w700))),
                onSelected: (_) => setState(() => _tab = i),
              ),
            ),
          ],
        ]),
      );

  Future<void> _menu(String v) async {
    final c = _controller(_tab);
    switch (v) {
      case 'reload':
        await c.reload();
      case 'browser':
        // Google sometimes refuses a login inside an app; the secure browser tab always works
        await launchUrl(Uri.parse(_sites[_tab].url), mode: LaunchMode.inAppBrowserView);
      case 'clear':
        final ok = await showDialog<bool>(
          context: context,
          builder: (ctx) => AlertDialog(
            title: Text(tr('clearAiLoginQ')),
            content: Text(tr('clearAiLoginHint')),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: Text(tr('cancel'))),
              TextButton(onPressed: () => Navigator.pop(ctx, true), child: Text(tr('clearAiLogin'), style: const TextStyle(color: Colors.red))),
            ],
          ),
        );
        if (ok == true) {
          await clearAiWebData();
          for (final e in _controllers.entries) {
            await e.value.loadRequest(Uri.parse(_sites[e.key].url));
          }
        }
    }
  }

  @override
  Widget build(BuildContext context) {
    final progress = _progress[_tab] ?? 0;
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) async {
        if (didPop) return;
        final c = _controller(_tab);
        if (await c.canGoBack()) {
          await c.goBack();
        } else if (context.mounted) {
          Navigator.of(context).pop();
        }
      },
      child: Scaffold(
        appBar: BrandAppBar(
          title: tr('freeAi'),
          actions: [
            PopupMenuButton<String>(
              onSelected: _menu,
              itemBuilder: (_) => [
                PopupMenuItem(value: 'reload', child: Text(tr('reload'))),
                PopupMenuItem(value: 'browser', child: Text(tr('openSecureBrowser'))),
                PopupMenuItem(value: 'clear', child: Text(tr('clearAiLogin'))),
              ],
            ),
          ],
        ),
        body: Column(children: [
          _emailCard(),
          _chips(),
          if (progress > 0 && progress < 100) LinearProgressIndicator(value: progress / 100, minHeight: 2, color: kOrange),
          Expanded(
            child: IndexedStack(
              index: _tab,
              // pages load only when first opened, then stay alive so the chat is not lost when switching
              children: [for (var i = 0; i < _sites.length; i++) (_tab == i || _controllers.containsKey(i)) ? WebViewWidget(controller: _controller(i)) : const SizedBox.shrink()],
            ),
          ),
        ]),
      ),
    );
  }
}
