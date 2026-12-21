import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/api.dart';
import '../core/config.dart';
import '../core/i18n.dart';
import '../core/phone.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/pay_accounts.dart';

/// Caste / community choices offered on the admission form (stored as the selected text).
const _castes = [
  'શ્રી કારડીયા રાજપૂત સમાજ',
  'શ્રી નાડોદા રાજપૂત સમાજ',
  'શ્રી ગુર્જર રાજપૂત સમાજ',
  'શ્રી જિકારા રાજપૂત સમાજ',
  'શ્રી રાપર-પ્રાથર રાજપૂત સમાજ',
  'શ્રી વાવ-થરાદ-સુઇગામ રાજપૂત સમાજ',
  'શ્રી બાવનવાંટા રાજપૂત સમાજ',
  'શ્રી હિંદવાણી રાજપૂત સમાજ',
];
const _kOtherCaste = '__other__';

/// Document kinds: the key picks the translated label, the English text is what the office sees in the admin panel.
const _docKinds = {
  'leaving': 'Leaving certificate',
  'marksheet': 'Marksheet',
  'aadhaar': 'Aadhaar card',
  'casteCert': 'Caste certificate',
  'birthCert': 'Birth certificate',
  'other': 'Other',
};

/// Documents every new admission must include before the form can go further (checked again by the server):
/// the Aadhaar card, and at least ONE of leaving / caste / birth certificate.
const _requiredDocs = ['aadhaar'];
const _oneOfDocs = ['casteCert', 'leaving', 'birthCert'];
/// Shown as their own upload slots too, but optional
const _optionalDocs = ['marksheet'];
/// every document that has its own slot (anything else is listed as "Other")
const _slotDocs = [..._requiredDocs, ..._oneOfDocs, ..._optionalDocs];

/// New admission, mirroring the paper "Pravesh Form":
/// 1. candidate details  2. documents  3. rules & declaration  4. payment proof.
/// No login is needed; the office approves it and sends the login ID + password.
class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key, @visibleForTesting this.initialStep = 0});
  /// screen previews only: open a later step directly (the app always starts at 0)
  final int initialStep;

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _Doc {
  _Doc(this.kind, this.path);
  final String kind;
  final String path;
  /// AI reading of the certificate against the chosen caste (certificates only): null = not checked yet
  Map<String, dynamic>? ai;
  bool checking = false;
  /// the caste the AI check was made for (a changed caste needs a new check)
  String? checkedFor;
}

class _RegisterScreenState extends State<RegisterScreen> {
  static const _steps = ['reg_step_details', 'reg_step_docs', 'reg_step_rules', 'reg_step_pay'];

  final _detailsKey = GlobalKey<FormState>();
  final _payKey = GlobalKey<FormState>();
  late int _step = widget.initialStep;
  bool _loading = true;
  bool _busy = false;
  String? _loadError;
  String? _formNo;

  List<Map<String, dynamic>> _batches = [];
  List<Map<String, dynamic>> _accounts = [];
  Map<String, dynamic> _rules = {};

  String? _batch;
  String? _photo;
  bool _photoMissing = false; // shows the red hint after Continue was pressed without a photo
  bool _docsTried = false; // marks missing required documents red after Continue was pressed
  DateTime? _birth;
  String? _casteChoice; // one of _castes, or _kOtherCaste
  final _casteOther = TextEditingController();
  final _name = TextEditingController();
  final _education = TextEditingController();
  final _address = TextEditingController();
  final _native = TextEditingController();
  final _whatsapp = TextEditingController();
  final _email = TextEditingController();
  final _parent1 = TextEditingController();
  final _parent2 = TextEditingController();
  final _parentJob = TextEditingController();
  final List<_Doc> _docs = [];
  bool _accepted = false;
  final _amount = TextEditingController();
  final _reference = TextEditingController();
  DateTime _paidOn = DateTime.now();
  String? _shot;
  String? _account;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final c in [_casteOther, _name, _education, _address, _native, _whatsapp, _email, _parent1, _parent2, _parentJob, _amount, _reference]) {
      c.dispose();
    }
    super.dispose();
  }

  String get _casteText => _casteChoice == _kOtherCaste ? _casteOther.text.trim() : (_casteChoice ?? '');

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final d = (await Api.instance.get('/public/admission-info'))['data'] as Map<String, dynamic>;
      _batches = (d['batches'] as List).cast<Map<String, dynamic>>();
      _accounts = (d['accounts'] as List).cast<Map<String, dynamic>>();
      _rules = (d['rules'] as Map?)?.cast<String, dynamic>() ?? {};
      if (_batches.length == 1) _pickBatch(_batches.first['_id'] as String);
    } on ApiException catch (e) {
      _loadError = e.message;
    }
    if (mounted) setState(() => _loading = false);
  }

  void _pickBatch(String id) {
    _batch = id;
    final fee = _batches.firstWhere((b) => b['_id'] == id, orElse: () => {})['totalFee'];
    if (fee is num && fee > 0 && _amount.text.isEmpty) _amount.text = '${fee.toInt()}';
  }

  void _snack(String m) => ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));

  Future<void> _pickDate({required bool birth}) async {
    final now = DateTime.now();
    final d = await showDatePicker(
      context: context,
      initialDate: birth ? (_birth ?? DateTime(now.year - 22)) : _paidOn,
      firstDate: birth ? DateTime(1960) : now.subtract(const Duration(days: 90)),
      lastDate: now,
    );
    if (d != null) setState(() => birth ? _birth = d : _paidOn = d);
  }

  /// Upload (or replace) the file of one checklist slot
  Future<void> _uploadKind(String kind) async {
    final existing = _docs.indexWhere((d) => d.kind == kind);
    if (existing < 0 && _docs.length >= 6) return _snack(tr('reg_maxDocs'));
    final path = await pickFile(context, allowPdf: true);
    if (path == null || !mounted) return;
    final doc = _Doc(kind, path);
    setState(() {
      if (existing >= 0) {
        _docs[existing] = doc;
      } else {
        _docs.add(doc);
      }
    });
    if (_oneOfDocs.contains(kind)) _aiCheck(doc);
  }

  /// Sends the certificate to the server, where AI reads the caste written on it and compares it with the chosen one.
  /// Only a helper: whatever the answer, the form can go on and the office verifies by hand.
  Future<void> _aiCheck(_Doc doc) async {
    final caste = _casteText;
    if (caste.isEmpty || doc.checking) return;
    setState(() {
      doc.checking = true;
      doc.ai = null;
    });
    Map<String, dynamic> result;
    try {
      final res = await Api.instance.postMultipart(
        '/public/admissions/check-document',
        fields: {'caste': caste, 'fullName': _name.text.trim(), 'docTitle': _docKinds[doc.kind] ?? ''},
        files: {'file': [doc.path]},
      );
      result = (res['data'] as Map).cast<String, dynamic>();
    } on ApiException {
      result = {'status': 'error'};
    }
    if (!mounted) return;
    setState(() {
      doc.checking = false;
      doc.ai = result;
      doc.checkedFor = caste;
    });
  }

  /// re-check certificates whose check was made for another caste (the candidate went back and changed it)
  void _recheckStale() {
    for (final d in _docs) {
      if (_oneOfDocs.contains(d.kind) && !d.checking && d.checkedFor != null && d.checkedFor != _casteText) _aiCheck(d);
    }
  }

  Future<void> _addOther() async {
    if (_docs.length >= 6) return _snack(tr('reg_maxDocs'));
    final path = await pickFile(context, allowPdf: true);
    if (path == null || !mounted) return;
    setState(() => _docs.add(_Doc('other', path)));
  }

  bool get _hasOneOf => _docs.any((d) => _oneOfDocs.contains(d.kind));
  /// translated names of what is still missing
  List<String> get _missingDocs => [
        for (final k in _requiredDocs)
          if (!_docs.any((d) => d.kind == k)) tr('doc_$k'),
        if (!_hasOneOf) tr('reg_leavingOrCaste'),
      ];

  void _next() {
    if (_step == 0) {
      if (_batch == null) return _snack(tr('reg_chooseBatch'));
      final formOk = _detailsKey.currentState!.validate();
      if (_photo == null) {
        setState(() => _photoMissing = true);
        return _snack(tr('reg_photoErr'));
      }
      if (!formOk) return;
      _recheckStale();
    }
    // documents step: Aadhaar card + (leaving certificate or caste certificate) are compulsory
    if (_step == 1 && _missingDocs.isNotEmpty) {
      setState(() => _docsTried = true);
      return _snack(tr('reg_docsMissing', {'d': _missingDocs.join(', ')}));
    }
    if (_step == 2 && !_accepted) return _snack(tr('reg_acceptErr'));
    setState(() => _step++);
  }

  Future<void> _submit() async {
    if (!_payKey.currentState!.validate()) return;
    if (_shot == null) return _snack(tr('attachShot'));
    setState(() => _busy = true);
    try {
      final res = await Api.instance.postMultipart(
        '/public/admissions',
        fields: {
          'batch': _batch!,
          'fullName': _name.text.trim(),
          if (_birth != null) 'birthDate': _birth!.toIso8601String(),
          'caste': _casteText,
          'education': _education.text.trim(),
          'currentAddress': _address.text.trim(),
          'nativePlace': _native.text.trim(),
          'whatsapp': normalizePhone(_whatsapp.text.trim()),
          'email': _email.text.trim(),
          'parentPhone1': _parent1.text.trim(),
          'parentPhone2': _parent2.text.trim(),
          'parentJob': _parentJob.text.trim(),
          'documentTitles': jsonEncode([for (final d in _docs) _docKinds[d.kind]]),
          'aiCheckTokens': jsonEncode([for (final d in _docs) if (d.ai?['token'] is String && d.checkedFor == _casteText) d.ai!['token']]),
          'rulesAccepted': 'true',
          'amount': _amount.text.trim(),
          'paidOn': _paidOn.toIso8601String(),
          'reference': _reference.text.trim(),
          'account': ?_account,
        },
        files: {
          if (_photo != null) 'photo': [_photo!],
          'documents': [for (final d in _docs) d.path],
          'screenshot': [_shot!],
        },
      );
      setState(() => _formNo = (res['data'] as Map)['formNo'] as String?);
    } on ApiException catch (e) {
      _snack(e.message);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  InputDecoration _dec(String label, {String? hint, IconData? icon}) => InputDecoration(labelText: label, hintText: hint, prefixIcon: icon == null ? null : Icon(icon));

  String? _optionalPhone(String? v) {
    final t = (v ?? '').trim();
    return t.isEmpty || isValidPhone(t) ? null : tr('reg_phoneErr');
  }

  Widget _details() => Form(
        key: _detailsKey,
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          DropdownButtonFormField<String>(
            initialValue: _batch,
            decoration: _dec(tr('reg_batch'), icon: Icons.layers_outlined),
            items: [for (final b in _batches) DropdownMenuItem(value: b['_id'] as String, child: Text('${b['name']}'))],
            onChanged: (v) => setState(() => _pickBatch(v!)),
          ),
          const SizedBox(height: 14),
          Row(children: [
            GestureDetector(
              onTap: () async {
                final p = await pickFile(context);
                if (p != null) {
                  setState(() {
                    _photo = p;
                    _photoMissing = false;
                  });
                }
              },
              child: Container(
                width: 84,
                height: 104,
                clipBehavior: Clip.antiAlias,
                decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(12), border: Border.all(color: kPeachStrong)),
                child: _photo == null
                    ? Column(mainAxisAlignment: MainAxisAlignment.center, children: [const Icon(Icons.add_a_photo_outlined, color: kOrange), const SizedBox(height: 4), Text(tr('reg_photoHint'), textAlign: TextAlign.center, style: TextStyle(fontSize: 11, color: kMuted))])
                    : Image.file(File(_photo!), fit: BoxFit.cover),
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Text(
                _photoMissing ? tr('reg_photoErr') : tr('reg_photoNote'),
                style: TextStyle(color: _photoMissing ? Colors.red : kMuted, height: 1.4, fontWeight: _photoMissing ? FontWeight.w700 : FontWeight.normal),
              ),
            ),
          ]),
          const SizedBox(height: 14),
          TextFormField(controller: _name, textCapitalization: TextCapitalization.words, decoration: _dec(tr('reg_fullName'), icon: Icons.person_outline), validator: (v) => (v ?? '').trim().length < 3 ? tr('reg_fullNameErr') : null),
          const SizedBox(height: 12),
          InkWell(
            onTap: () => _pickDate(birth: true),
            child: InputDecorator(decoration: _dec(tr('reg_birth'), icon: Icons.cake_outlined), child: Text(_birth == null ? tr('reg_selectDate') : DateFormat('d MMM y').format(_birth!), style: TextStyle(color: _birth == null ? kMuted : kInk))),
          ),
          const SizedBox(height: 12),
          DropdownButtonFormField<String>(
            initialValue: _casteChoice,
            isExpanded: true,
            decoration: _dec(tr('reg_caste'), icon: Icons.groups_outlined),
            hint: Text(tr('reg_casteSelect')),
            items: [
              for (final c in _castes) DropdownMenuItem(value: c, child: Text(c, overflow: TextOverflow.ellipsis)),
              DropdownMenuItem(value: _kOtherCaste, child: Text(tr('reg_casteOther'))),
            ],
            onChanged: (v) => setState(() => _casteChoice = v),
            validator: (v) => v == null ? tr('reg_casteErr') : null,
          ),
          if (_casteChoice == _kOtherCaste) ...[
            const SizedBox(height: 12),
            TextFormField(
              controller: _casteOther,
              decoration: _dec(tr('reg_casteOtherHint')),
              validator: (v) => _casteChoice == _kOtherCaste && (v ?? '').trim().isEmpty ? tr('reg_casteOtherHint') : null,
            ),
          ],
          const SizedBox(height: 12),
          TextFormField(controller: _education, decoration: _dec(tr('reg_education'), icon: Icons.school_outlined)),
          const SizedBox(height: 12),
          TextFormField(controller: _address, maxLines: 3, decoration: _dec(tr('reg_address'), icon: Icons.home_outlined)),
          const SizedBox(height: 12),
          TextFormField(controller: _native, maxLines: 2, decoration: _dec(tr('reg_native'), icon: Icons.location_on_outlined)),
          const SizedBox(height: 12),
          TextFormField(
            controller: _whatsapp,
            keyboardType: TextInputType.phone,
            inputFormatters: [PhoneFormatter()],
            decoration: _dec(tr('reg_whatsapp'), hint: tr('reg_whatsappHint'), icon: Icons.phone_android).copyWith(helperText: tr('reg_loginIdNote')),
            validator: (v) => isValidPhone(normalizePhone((v ?? '').trim())) ? null : tr('reg_phoneErr'),
          ),
          const SizedBox(height: 12),
          TextFormField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            decoration: _dec(tr('reg_email'), icon: Icons.mail_outline),
            validator: (v) => (v ?? '').trim().isEmpty || RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(v!.trim()) ? null : tr('reg_emailErr'),
          ),
          const SizedBox(height: 12),
          TextFormField(controller: _parent1, keyboardType: TextInputType.phone, inputFormatters: [PhoneFormatter()], decoration: _dec(tr('reg_parent1'), icon: Icons.phone_outlined), validator: _optionalPhone),
          const SizedBox(height: 12),
          TextFormField(controller: _parent2, keyboardType: TextInputType.phone, inputFormatters: [PhoneFormatter()], decoration: _dec(tr('reg_parent2'), icon: Icons.phone_outlined), validator: _optionalPhone),
          const SizedBox(height: 12),
          TextFormField(controller: _parentJob, decoration: _dec(tr('reg_parentJob'), icon: Icons.work_outline)),
        ]),
      );

  Widget _docSlot(String kind, {required bool required, bool oneOf = false}) {
    final d = _docs.where((x) => x.kind == kind).firstOrNull;
    // a "one of" slot is satisfied when either of the pair is uploaded
    if (oneOf) required = !_hasOneOf;
    final missing = d == null && required && _docsTried;
    final card = Card(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14), side: BorderSide(color: missing ? Colors.red : d != null ? const Color(0xFF86EFAC) : kLine, width: missing ? 1.5 : 1)),
      child: ListTile(
        onTap: () => _uploadKind(kind),
        leading: Icon(d == null ? Icons.upload_file : Icons.check_circle, color: d == null ? (missing ? Colors.red : kOrange) : const Color(0xFF059669)),
        title: Text('${tr('doc_$kind')}${required ? ' *' : ''}', style: const TextStyle(fontWeight: FontWeight.w700)),
        subtitle: Text(
          d != null ? d.path.split(RegExp(r'[\\/]')).last : (required ? (missing ? tr('reg_docRequired') : tr('reg_docTapUpload')) : tr('reg_docOptional')),
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(color: missing ? Colors.red : null),
        ),
        trailing: d == null
            ? Text(tr('reg_upload'), style: const TextStyle(color: kOrange, fontWeight: FontWeight.w800))
            : IconButton(icon: const Icon(Icons.close), tooltip: tr('remove'), onPressed: () => setState(() => _docs.remove(d))),
      ),
    );
    if (d == null || !_oneOfDocs.contains(kind) || (d.ai == null && !d.checking)) return card;
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [card, _aiBadge(d), const SizedBox(height: 4)]);
  }

  /// The AI result under a certificate: green "AI-verified" when the caste on the document is the chosen samaj
  Widget _aiBadge(_Doc d) {
    if (d.checking) {
      return Padding(
        padding: const EdgeInsets.fromLTRB(12, 2, 12, 6),
        child: Row(children: [
          const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2)),
          const SizedBox(width: 10),
          Expanded(child: Text(tr('ai_checking'), style: TextStyle(color: kMuted, fontSize: 13))),
        ]),
      );
    }
    final ai = d.ai!;
    final status = '${ai['status'] ?? 'error'}';
    const green = Color(0xFF059669);
    final (Color color, IconData icon) = switch (status) {
      'verified' => (green, Icons.verified_rounded),
      'partial' => (const Color(0xFFD97706), Icons.info_rounded),
      'mismatch' => (const Color(0xFFDC2626), Icons.error_rounded),
      'unreadable' => (const Color(0xFFDC2626), Icons.image_not_supported_rounded),
      _ => (kMuted, Icons.help_rounded),
    };
    final found = '${ai['casteFound'] ?? ''}'.trim();
    return Container(
      margin: const EdgeInsets.fromLTRB(4, 0, 4, 6),
      padding: const EdgeInsets.fromLTRB(12, 8, 6, 8),
      decoration: BoxDecoration(color: color.withValues(alpha: 0.09), borderRadius: BorderRadius.circular(10), border: Border.all(color: color.withValues(alpha: 0.45))),
      child: Row(children: [
        Icon(icon, color: color, size: 20),
        const SizedBox(width: 8),
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(tr('ai_$status'), style: TextStyle(color: color, fontWeight: FontWeight.w800, fontSize: status == 'verified' ? 14 : 12.5)),
            if (found.isNotEmpty) Text('${tr('ai_found')}: $found', style: TextStyle(color: kMuted, fontSize: 12)),
          ]),
        ),
        if (status != 'verified') TextButton(onPressed: () => _aiCheck(d), child: Text(tr('ai_recheck'))),
      ]),
    );
  }

  Widget _documents() => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(tr('reg_docsIntroOneOf'), style: TextStyle(color: kMuted, height: 1.45)),
        const SizedBox(height: 12),
        for (final k in _requiredDocs) _docSlot(k, required: true),
        Padding(
          padding: const EdgeInsets.fromLTRB(4, 8, 4, 2),
          child: Text(tr('reg_oneOfTitle'), style: TextStyle(fontSize: 12.5, fontWeight: FontWeight.w800, color: _docsTried && !_hasOneOf ? Colors.red : kMuted)),
        ),
        for (final k in _oneOfDocs) _docSlot(k, required: true, oneOf: true),
        const SizedBox(height: 8),
        for (final k in _optionalDocs) _docSlot(k, required: false),
        const SizedBox(height: 8),
        // any extra files ("Other")
        for (var i = 0; i < _docs.length; i++)
          if (!_slotDocs.contains(_docs[i].kind))
          Card(
            child: ListTile(
              leading: Icon(_docs[i].path.toLowerCase().endsWith('.pdf') ? Icons.picture_as_pdf : Icons.image_outlined, color: kOrange),
              title: Text(tr('doc_${_docs[i].kind}'), style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(_docs[i].path.split(RegExp(r'[\\/]')).last, maxLines: 1, overflow: TextOverflow.ellipsis),
              trailing: IconButton(icon: const Icon(Icons.close), onPressed: () => setState(() => _docs.removeAt(i))),
            ),
          ),
        OutlinedButton.icon(onPressed: _addOther, icon: const Icon(Icons.add), label: Text(tr('reg_addOtherDoc'))),
      ]);

  Widget _rulesStep() {
    final text = (_rules['rulesText'] ?? '').toString();
    final file = (_rules['rulesFile'] ?? '').toString();
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text(tr('reg_rulesTitle'), style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800)),
      const SizedBox(height: 8),
      if (text.isEmpty && file.isEmpty) Text(tr('reg_rulesNone'), style: TextStyle(color: kMuted)),
      if (text.isNotEmpty)
        Container(
          constraints: const BoxConstraints(maxHeight: 340),
          padding: const EdgeInsets.all(12),
          decoration: BoxDecoration(color: kSurface, borderRadius: BorderRadius.circular(12), border: Border.all(color: kLine)),
          child: SingleChildScrollView(child: Text(text, style: const TextStyle(height: 1.5))),
        ),
      if (file.isNotEmpty) ...[
        const SizedBox(height: 8),
        OutlinedButton.icon(onPressed: () => launchUrl(Uri.parse(resolveUrl(file)), mode: LaunchMode.externalApplication), icon: const Icon(Icons.description_outlined), label: Text(tr('reg_openRules'))),
      ],
      if ((_rules['note'] ?? '').toString().isNotEmpty) Padding(padding: const EdgeInsets.only(top: 8), child: Text('${_rules['note']}', style: TextStyle(color: kMuted))),
      const SizedBox(height: 14),
      Container(
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(12)),
        child: Text(tr('reg_declaration'), style: const TextStyle(height: 1.45)),
      ),
      CheckboxListTile(
        value: _accepted,
        onChanged: (v) => setState(() => _accepted = v ?? false),
        controlAffinity: ListTileControlAffinity.leading,
        contentPadding: EdgeInsets.zero,
        title: Text(tr('reg_accept'), style: const TextStyle(fontWeight: FontWeight.w600)),
      ),
    ]);
  }

  Widget _payment() {
    final amt = num.tryParse(_amount.text.trim());
    return Form(
      key: _payKey,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(tr('reg_payIntro'), style: TextStyle(color: kMuted, height: 1.45)),
        const SizedBox(height: 12),
        PayAccounts(accounts: _accounts, amount: amt),
        if (_accounts.length > 1)
          DropdownButtonFormField<String>(
            initialValue: _account,
            decoration: _dec(tr('paidTo')),
            items: [for (final a in _accounts) DropdownMenuItem(value: a['_id'] as String, child: Text('${a['label']}'))],
            onChanged: (v) => setState(() => _account = v),
          ),
        const SizedBox(height: 12),
        TextFormField(
          controller: _amount,
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          onChanged: (_) => setState(() {}),
          decoration: _dec(tr('amountPaid'), icon: Icons.currency_rupee),
          validator: (v) => (num.tryParse((v ?? '').trim()) ?? 0) < 1 ? tr('enterAmount') : null,
        ),
        const SizedBox(height: 12),
        InkWell(
          onTap: () => _pickDate(birth: false),
          child: InputDecorator(decoration: _dec(tr('paymentDate'), icon: Icons.event), child: Text(DateFormat('d MMM y').format(_paidOn))),
        ),
        const SizedBox(height: 12),
        TextFormField(controller: _reference, decoration: _dec(tr('txnId'), icon: Icons.tag)),
        const SizedBox(height: 14),
        InkWell(
          onTap: () async {
            final p = await pickFile(context, camera: false);
            if (p != null) setState(() => _shot = p);
          },
          child: Container(
            height: _shot == null ? 90 : 220,
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(12), border: Border.all(color: kPeachStrong)),
            child: _shot == null
                ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [const Icon(Icons.add_photo_alternate_outlined, color: kOrange), const SizedBox(height: 4), Text(tr('attachShotStar'))]))
                : Image.file(File(_shot!), fit: BoxFit.contain),
          ),
        ),
      ]),
    );
  }

  Widget _done() => Padding(
        padding: const EdgeInsets.all(24),
        child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
          const Icon(Icons.check_circle, size: 76, color: Color(0xFF059669)),
          const SizedBox(height: 14),
          Text(tr('reg_doneTitle'), style: const TextStyle(fontSize: 22, fontWeight: FontWeight.w800)),
          const SizedBox(height: 8),
          Text(tr('reg_formNo', {'n': _formNo ?? ''}), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: kBrand)),
          const SizedBox(height: 14),
          Text(tr('reg_doneMsg'), textAlign: TextAlign.center, style: TextStyle(color: kMuted, height: 1.5)),
          const SizedBox(height: 24),
          FilledButton(onPressed: () => Navigator.of(context).pop(), child: Text(tr('reg_backSignin'))),
        ]),
      );

  /// English / ગુજરાતી / हिन्दी switch, so a candidate can fill the form in their own language.
  Widget _languageChips() => Padding(
        padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
        child: Row(children: [
          for (final l in const [('en', 'English'), ('gu', 'ગુજરાતી'), ('hi', 'हिन्दी')])
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: ChoiceChip(
                showCheckmark: false,
                visualDensity: VisualDensity.compact,
                label: Text(l.$2),
                selected: Session.instance.lang == l.$1,
                selectedColor: kOrange,
                labelStyle: TextStyle(fontWeight: FontWeight.w700, color: Session.instance.lang == l.$1 ? Colors.white : kInk),
                onSelected: (_) => Session.instance.setLang(l.$1),
              ),
            ),
        ]),
      );

  @override
  Widget build(BuildContext context) => ListenableBuilder(listenable: Session.instance, builder: (context, _) => _page(context));

  Widget _page(BuildContext context) {
    if (_formNo != null) return Scaffold(body: SafeArea(child: Center(child: _done())));
    return Scaffold(
      appBar: AppBar(title: Text(tr('reg_title')), backgroundColor: kBrand, foregroundColor: Colors.white),
      body: _loading
          ? const Center(child: CircularProgressIndicator(color: kBrand))
          : _loadError != null
              ? Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: Column(mainAxisSize: MainAxisSize.min, children: [
                      Icon(Icons.cloud_off, size: 44, color: kMuted),
                      const SizedBox(height: 12),
                      Text(_loadError!, textAlign: TextAlign.center, style: TextStyle(color: kMuted)),
                      const SizedBox(height: 14),
                      OutlinedButton.icon(onPressed: _load, icon: const Icon(Icons.refresh), label: Text(tr('tryAgain'))),
                    ]),
                  ),
                )
              : Column(children: [
                  _languageChips(),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 4),
                    child: Row(children: [
                      for (var i = 0; i < _steps.length; i++) ...[
                        Expanded(
                          child: Column(children: [
                            Container(height: 4, decoration: BoxDecoration(color: i <= _step ? kOrange : kLine, borderRadius: BorderRadius.circular(4))),
                            const SizedBox(height: 4),
                            Text(tr(_steps[i]), style: TextStyle(fontSize: 11.5, fontWeight: i == _step ? FontWeight.w800 : FontWeight.w500, color: i <= _step ? kBrand : kMuted)),
                          ]),
                        ),
                        if (i < _steps.length - 1) const SizedBox(width: 6),
                      ],
                    ]),
                  ),
                  Expanded(
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.all(16),
                      child: [_details, _documents, _rulesStep, _payment][_step](),
                    ),
                  ),
                  SafeArea(
                    top: false,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                      child: Row(children: [
                        if (_step > 0)
                          OutlinedButton(
                            style: OutlinedButton.styleFrom(minimumSize: const Size(110, kButtonHeight)),
                            onPressed: _busy ? null : () => setState(() => _step--),
                            child: Text(tr('reg_back')),
                          ),
                        if (_step > 0) const SizedBox(width: 12),
                        Expanded(
                          child: FilledButton(
                            onPressed: _busy ? null : (_step == _steps.length - 1 ? _submit : _next),
                            child: _busy
                                ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white))
                                : Text(_step == _steps.length - 1 ? tr('reg_submit') : tr('reg_continue'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
                          ),
                        ),
                      ]),
                    ),
                  ),
                ]),
    );
  }
}
