import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/session.dart';
import '../core/config.dart';
import '../core/i18n.dart';
import '../core/phone.dart';
import '../core/theme.dart';
import '../widgets/server_dialog.dart';
import 'register_screen.dart';
import 'admission_status_dialog.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _form = GlobalKey<FormState>();
  final _id = TextEditingController();
  final _pw = TextEditingController();
  bool _busy = false;
  bool _hide = true;
  bool _remember = true;
  String? _error;
  String _supportPhone = '';
  String _supportHours = '';

  @override
  void initState() {
    super.initState();
    // "Remember me": fill in the ID / password saved at the last sign-in
    Session.instance.savedLogin().then((s) {
      if (!mounted) return;
      setState(() {
        _remember = s.remember;
        if (_id.text.isEmpty) _id.text = s.id;
        if (_pw.text.isEmpty) _pw.text = s.password;
      });
    });
    _loadSupport();
  }

  /// Support number / hours set by the admin (App settings). Shown on the support card; hidden if not set.
  Future<void> _loadSupport() async {
    try {
      final d = (await Api.instance.get('/public/support-info'))['data'] as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _supportPhone = (d['supportPhone'] ?? '').toString();
        _supportHours = (d['supportHours'] ?? '').toString();
      });
    } catch (_) {
      // older server or offline: the card still shows, just without a number
    }
  }

  @override
  void dispose() {
    _id.dispose();
    _pw.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final id = _id.text.trim();
      await Session.instance.login(looksLikePhone(id) ? normalizePhone(id) : id, _pw.text, remember: _remember);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: Session.instance, builder: (context, _) => _page(context));

  /// The "+91" shown inside the ID box while it is empty or holds a number (display only: the
  /// typed text and the sign-in logic are unchanged; it hides as soon as an e-mail is typed).
  bool get _showCountryCode => _id.text.isEmpty || looksLikePhone(_id.text);

  Widget _page(BuildContext context) {
    final top = MediaQuery.of(context).padding.top;
    return Scaffold(
      body: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _header(top),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 20, 24, 0),
              child: Form(
                key: _form,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    TextFormField(
                      controller: _id,
                      keyboardType: TextInputType.emailAddress,
                      textInputAction: TextInputAction.next,
                      autofillHints: const [AutofillHints.username],
                      inputFormatters: [LoginIdFormatter()],
                      onChanged: (_) => setState(() {}),
                      style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w600),
                      decoration: _box(
                        label: tr('idLabel'),
                        helper: tr('idHelper'),
                        prefix: Row(mainAxisSize: MainAxisSize.min, children: [
                          const SizedBox(width: 14),
                          Icon(Icons.person_outline, color: kInk),
                          if (_showCountryCode) ...[
                            const SizedBox(width: 10),
                            Text('+91', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: kInk)),
                            Container(width: 1, height: 22, margin: const EdgeInsets.only(left: 10), color: kBorder),
                          ],
                          const SizedBox(width: 10),
                        ]),
                      ),
                      validator: (v) {
                        final t = (v ?? '').trim();
                        if (t.isEmpty) return tr('idRequired');
                        if (looksLikePhone(t) && !isValidPhone(normalizePhone(t))) return 'Enter a valid 10-digit mobile number';
                        return null;
                      },
                    ),
                    const SizedBox(height: 16),
                    TextFormField(
                      controller: _pw,
                      obscureText: _hide,
                      enableSuggestions: false,
                      autocorrect: false,
                      textCapitalization: TextCapitalization.none,
                      onFieldSubmitted: (_) => _submit(),
                      autofillHints: const [AutofillHints.password],
                      decoration: _box(
                        label: tr('password'),
                        prefix: Padding(padding: const EdgeInsets.symmetric(horizontal: 14), child: Icon(Icons.lock_outline, color: kInk)),
                        suffix: IconButton(
                          icon: Icon(_hide ? Icons.visibility_off_outlined : Icons.visibility_outlined, color: kInk),
                          onPressed: () => setState(() => _hide = !_hide),
                        ),
                      ),
                      validator: (v) => (v == null || v.isEmpty) ? tr('passwordRequired') : null,
                    ),
                    const SizedBox(height: 6),
                    InkWell(
                      borderRadius: BorderRadius.circular(8),
                      onTap: () => setState(() => _remember = !_remember),
                      child: Row(children: [
                        Checkbox(value: _remember, activeColor: kOrange, onChanged: (v) => setState(() => _remember = v ?? true)),
                        Text(tr('rememberMe'), style: TextStyle(fontWeight: FontWeight.w600, fontSize: 15, color: kInk)),
                      ]),
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(color: kTintRed, borderRadius: BorderRadius.circular(10)),
                        child: Text(_error!, style: const TextStyle(color: Color(0xFFB91C1C))),
                      ),
                    ],
                    const SizedBox(height: 16),
                    _signInButton(),
                    const SizedBox(height: 14),
                    SizedBox(
                      child: OutlinedButton.icon(
                        style: OutlinedButton.styleFrom(
                          minimumSize: const Size.fromHeight(54),
                          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                          backgroundColor: kSurface,
                          side: BorderSide(color: kPeachStrong, width: 1.4),
                          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
                        ),
                        onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const RegisterScreen())),
                        icon: const Icon(Icons.person_add_alt_outlined),
                        label: Text(tr('newAdmission'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                      ),
                    ),
                    const SizedBox(height: 4),
                    TextButton(
                      onPressed: () => showAdmissionStatusDialog(context),
                      child: Text(tr('checkAdmission'), style: const TextStyle(fontSize: 16)),
                    ),
                    Divider(color: kBorder, height: 20),
                    Text(tr('forgotPassword'), textAlign: TextAlign.center, style: TextStyle(color: kInk, fontSize: 13)),
                    const SizedBox(height: 16),
                    _supportCard(),
                    const SizedBox(height: 4),
                    Center(
                      child: TextButton.icon(
                        onPressed: () async {
                          await showServerDialog(context);
                          if (mounted) setState(() {});
                        },
                        icon: const Icon(Icons.dns_outlined, size: 14),
                        label: Text('Server: ${ServerConfig.url}', style: TextStyle(fontSize: 11, color: kMuted)),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            _footer(),
          ],
        ),
      ),
    );
  }

  InputDecoration _box({required String label, String? helper, required Widget prefix, Widget? suffix}) {
    OutlineInputBorder line(Color c, [double w = 1.2]) =>
        OutlineInputBorder(borderRadius: BorderRadius.circular(18), borderSide: BorderSide(color: c, width: w));
    return InputDecoration(
      labelText: label,
      helperText: helper,
      helperStyle: TextStyle(color: kInk, fontSize: 13),
      floatingLabelBehavior: FloatingLabelBehavior.always,
      labelStyle: TextStyle(color: kInk, fontSize: 16),
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 20),
      prefixIcon: prefix,
      suffixIcon: suffix,
      border: line(kBorder),
      enabledBorder: line(kBorder),
      focusedBorder: line(kOrange, 1.6),
    );
  }

  Widget _signInButton() => DecoratedBox(
        decoration: BoxDecoration(
          gradient: const LinearGradient(colors: [Color(0xFFE5670E), kBrand]),
          borderRadius: BorderRadius.circular(18),
          boxShadow: [BoxShadow(color: kOrange.withValues(alpha: 0.28), blurRadius: 14, offset: const Offset(0, 6))],
        ),
        child: SizedBox(
          height: 56,
          child: FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: Colors.transparent,
              disabledBackgroundColor: Colors.transparent,
              shadowColor: Colors.transparent,
              shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
            ),
            onPressed: _busy ? null : _submit,
            child: _busy
                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                : Text(tr('signIn'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: Colors.white)),
          ),
        ),
      );

  Widget _header(double top) => ClipPath(
        clipper: _WaveClipper(),
        child: Container(
          padding: EdgeInsets.fromLTRB(20, top + 10, 20, 46),
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              colors: [Color(0xFFF07A1A), Color(0xFFC0520C), Color(0xFF6E3314)],
              begin: Alignment.topLeft,
              end: Alignment.bottomRight,
            ),
          ),
          child: Stack(
            children: [
              // faint temple in the background, as in the design
              Positioned(
                right: -18,
                bottom: -10,
                child: Icon(Icons.temple_hindu, size: 190, color: Colors.white.withValues(alpha: 0.08)),
              ),
              Positioned(right: 0, top: 0, child: _languageButton()),
              Center(
                child: Column(
                  children: [
                    const SizedBox(height: 30),
                    Container(
                      padding: const EdgeInsets.all(4),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        shape: BoxShape.circle,
                        boxShadow: [BoxShadow(color: Colors.black.withValues(alpha: 0.25), blurRadius: 16, offset: const Offset(0, 6))],
                      ),
                      child: Image.asset('assets/logo.png', width: 104, height: 104),
                    ),
                    const SizedBox(height: 14),
                    const Text('શ્રી રાજભવાની સરસ્વતી ધામ',
                        textAlign: TextAlign.center, style: TextStyle(color: Colors.white, fontSize: 25, fontWeight: FontWeight.w800)),
                    const SizedBox(height: 6),
                    Row(mainAxisAlignment: MainAxisAlignment.center, children: [
                      Container(width: 44, height: 1, color: const Color(0xFFFFD9A8)),
                      const Padding(
                        padding: EdgeInsets.symmetric(horizontal: 12),
                        child: Text('Gyan | Seva | Safalta', style: TextStyle(color: Color(0xFFFFD9A8), fontSize: 16, fontWeight: FontWeight.w700)),
                      ),
                      Container(width: 44, height: 1, color: const Color(0xFFFFD9A8)),
                    ]),
                  ],
                ),
              ),
            ],
          ),
        ),
      );

  /// English / ગુજરાતી / हिन्दी, kept from the old screen as a small menu in the header.
  Widget _languageButton() {
    const langs = [('en', 'English'), ('gu', 'ગુજરાતી'), ('hi', 'हिन्दी')];
    final current = langs.firstWhere((l) => l.$1 == Session.instance.lang, orElse: () => langs.first);
    return PopupMenuButton<String>(
      tooltip: tr('language'),
      onSelected: Session.instance.setLang,
      itemBuilder: (_) => [for (final l in langs) CheckedPopupMenuItem(value: l.$1, checked: l.$1 == current.$1, child: Text(l.$2))],
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.18), borderRadius: BorderRadius.circular(20)),
        child: Row(mainAxisSize: MainAxisSize.min, children: [
          const Icon(Icons.translate, size: 16, color: Colors.white),
          const SizedBox(width: 6),
          Text(current.$2, style: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700, fontSize: 13)),
        ]),
      ),
    );
  }

  Widget _supportCard() {
    final phone = _supportPhone.trim();
    final hours = _supportHours.trim();
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: kPeachSoft,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(color: const Color(0xFFF2A766), width: 1.3),
      ),
      child: IntrinsicHeight(
        child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [
          Container(
            width: 64,
            height: 64,
            decoration: BoxDecoration(color: kPeachStrong, shape: BoxShape.circle),
            child: const Icon(Icons.headset_mic_outlined, color: kOrange, size: 34),
          ),
          Container(width: 1.5, margin: const EdgeInsets.symmetric(horizontal: 14), color: const Color(0xFFE38B3F)),
          Expanded(
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(tr('loginSupport'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800, color: kBrand)),
              const SizedBox(height: 4),
              Text(tr('loginSupportBody'), style: TextStyle(fontSize: 13, color: kInk, height: 1.3)),
              if (phone.isNotEmpty) ...[
                const SizedBox(height: 10),
                Material(
                  color: const Color(0xFFD9F2DF),
                  borderRadius: BorderRadius.circular(22),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(22),
                    onTap: () => launchUrl(Uri.parse('tel:${phone.replaceAll(RegExp(r'[^\d+]'), '')}')),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
                      child: Row(mainAxisSize: MainAxisSize.min, children: [
                        const Icon(Icons.call, color: Color(0xFF15803D), size: 20),
                        const SizedBox(width: 10),
                        Flexible(child: Text(_prettyPhone(phone), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: Color(0xFF202B3A)))),
                      ]),
                    ),
                  ),
                ),
              ],
              if (hours.isNotEmpty) ...[
                const SizedBox(height: 8),
                Row(children: [
                  Icon(Icons.schedule, size: 18, color: kBrand),
                  const SizedBox(width: 8),
                  Expanded(child: Text('${tr('officeHours')}: $hours', style: TextStyle(fontSize: 13, color: kInk))),
                ]),
              ],
            ]),
          ),
        ]),
      ),
    );
  }

  /// "9876543210" -> "+91 98765 43210"; anything else is shown as the admin typed it.
  String _prettyPhone(String v) {
    final d = normalizePhone(v);
    return isValidPhone(d) ? '+91 ${d.substring(0, 5)} ${d.substring(5)}' : v;
  }

  Widget _footer() => Column(children: [
        const SizedBox(height: 10),
        Row(mainAxisAlignment: MainAxisAlignment.center, children: [
          Container(width: 50, height: 1, color: kBrand),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12),
            child: Text('Learn • Prepare • Achieve', style: TextStyle(color: kBrandText, fontSize: 16, fontWeight: FontWeight.w600)),
          ),
          Container(width: 50, height: 1, color: kBrand),
        ]),
        const SizedBox(height: 12),
        ClipPath(
          clipper: _WaveClipper(top: true),
          child: Container(
            height: 54 + MediaQuery.of(context).padding.bottom,
            decoration: const BoxDecoration(gradient: LinearGradient(colors: [Color(0xFFF59A3C), kOrange, Color(0xFFC0520C)])),
          ),
        ),
      ]);
}

/// Curved edge for the header (bottom wave) and footer (top wave).
class _WaveClipper extends CustomClipper<Path> {
  _WaveClipper({this.top = false});
  final bool top;

  @override
  Path getClip(Size s) {
    final p = Path();
    if (top) {
      p.moveTo(0, s.height * 0.45);
      p.quadraticBezierTo(s.width * 0.25, 0, s.width * 0.55, s.height * 0.25);
      p.quadraticBezierTo(s.width * 0.8, s.height * 0.42, s.width, s.height * 0.15);
      p.lineTo(s.width, s.height);
      p.lineTo(0, s.height);
    } else {
      p.lineTo(0, s.height - 34);
      p.quadraticBezierTo(s.width * 0.22, s.height, s.width * 0.5, s.height - 22);
      p.quadraticBezierTo(s.width * 0.8, s.height - 46, s.width, s.height - 10);
      p.lineTo(s.width, 0);
    }
    p.close();
    return p;
  }

  @override
  bool shouldReclip(_WaveClipper old) => old.top != top;
}
