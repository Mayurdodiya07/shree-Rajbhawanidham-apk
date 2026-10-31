import 'package:flutter/material.dart';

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
  String? _error;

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
      await Session.instance.login(looksLikePhone(id) ? normalizePhone(id) : id, _pw.text);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: Session.instance, builder: (context, _) => _page(context));

  Widget _page(BuildContext context) {
    return Scaffold(
      body: Column(
        children: [
          Container(
            width: double.infinity,
            padding: EdgeInsets.fromLTRB(24, MediaQuery.of(context).padding.top + 36, 24, 32),
            decoration: const BoxDecoration(
              gradient: LinearGradient(colors: [kBrand, Color(0xFF6B2A08)], begin: Alignment.topLeft, end: Alignment.bottomRight),
              borderRadius: BorderRadius.only(bottomLeft: Radius.circular(32), bottomRight: Radius.circular(32)),
            ),
            child: Column(
              children: [
                Container(
                  padding: const EdgeInsets.all(3),
                  decoration: const BoxDecoration(color: Colors.white, shape: BoxShape.circle),
                  child: Image.asset('assets/logo.png', width: 92, height: 92),
                ),
                SizedBox(height: 12),
                Text('શ્રી રાજભવાની સરસ્વતી ધામ',
                    textAlign: TextAlign.center, style: TextStyle(color: Colors.white, fontSize: 22, fontWeight: FontWeight.w800)),
                SizedBox(height: 4),
                Text('GPSC Class 1–2 · Arambh Batch', style: TextStyle(color: Color(0xFFFFD9B8))),
              ],
            ),
          ),
          Expanded(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: Form(
                key: _form,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(tr('studentLogin'), style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w700, color: kInk)),
                    const SizedBox(height: 4),
                    Text(tr('loginHint'), style: const TextStyle(color: kMuted)),
                    const SizedBox(height: 12),
                    ListenableBuilder(
                      listenable: Session.instance,
                      builder: (_, _) => Row(children: [
                        for (final l in const [('en', 'English'), ('gu', 'ગુજરાતી'), ('hi', 'हिन्दी')])
                          Padding(
                            padding: const EdgeInsets.only(right: 8),
                            child: ChoiceChip(
                              showCheckmark: false,
                              label: Text(l.$2),
                              selected: Session.instance.lang == l.$1,
                              selectedColor: kOrange,
                              labelStyle: TextStyle(fontWeight: FontWeight.w700, color: Session.instance.lang == l.$1 ? Colors.white : kInk),
                              onSelected: (_) => Session.instance.setLang(l.$1),
                            ),
                          ),
                      ]),
                    ),
                    const SizedBox(height: 14),
                    TextFormField(
                      controller: _id,
                      keyboardType: TextInputType.emailAddress,
                      textInputAction: TextInputAction.next,
                      autofillHints: const [AutofillHints.username],
                      inputFormatters: [LoginIdFormatter()],
                      decoration: InputDecoration(
                        labelText: tr('idLabel'),
                        helperText: tr('idHelper'),
                        prefixIcon: const Icon(Icons.person_outline),
                      ),
                      validator: (v) {
                        final t = (v ?? '').trim();
                        if (t.isEmpty) return tr('idRequired');
                        if (looksLikePhone(t) && !isValidPhone(normalizePhone(t))) return 'Enter a valid 10-digit mobile number';
                        return null;
                      },
                    ),
                    const SizedBox(height: 14),
                    TextFormField(
                      controller: _pw,
                      obscureText: _hide,
                      enableSuggestions: false,
                      autocorrect: false,
                      textCapitalization: TextCapitalization.none,
                      onFieldSubmitted: (_) => _submit(),
                      autofillHints: const [AutofillHints.password],
                      decoration: InputDecoration(
                        labelText: tr('password'),
                        prefixIcon: const Icon(Icons.lock_outline),
                        suffixIcon: IconButton(
                          icon: Icon(_hide ? Icons.visibility_off_outlined : Icons.visibility_outlined),
                          onPressed: () => setState(() => _hide = !_hide),
                        ),
                      ),
                      validator: (v) => (v == null || v.isEmpty) ? tr('passwordRequired') : null,
                    ),
                    if (_error != null) ...[
                      const SizedBox(height: 14),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(color: const Color(0xFFFEF2F2), borderRadius: BorderRadius.circular(10)),
                        child: Text(_error!, style: const TextStyle(color: Color(0xFFB91C1C))),
                      ),
                    ],
                    const SizedBox(height: 22),
                    FilledButton(
                      onPressed: _busy ? null : _submit,
                      child: _busy
                          ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                          : Text(tr('signIn'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                    ),
                    const SizedBox(height: 14),
                    OutlinedButton.icon(
                      onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const RegisterScreen())),
                      icon: const Icon(Icons.how_to_reg_outlined),
                      label: Text(tr('newAdmission')),
                    ),
                    TextButton(onPressed: () => showAdmissionStatusDialog(context), child: Text(tr('checkAdmission'))),
                    const SizedBox(height: 8),
                    Text(tr('forgotPassword'), textAlign: TextAlign.center, style: const TextStyle(color: kMuted, fontSize: 12)),
                    const SizedBox(height: 8),
                    TextButton.icon(
                      onPressed: () async {
                        await showServerDialog(context);
                        if (mounted) setState(() {});
                      },
                      icon: const Icon(Icons.dns_outlined, size: 16),
                      label: Text('Server: ${ServerConfig.url}', style: const TextStyle(fontSize: 12)),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
