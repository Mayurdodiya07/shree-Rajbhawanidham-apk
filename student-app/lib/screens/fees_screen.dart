import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:intl/intl.dart';
import 'package:razorpay_flutter/razorpay_flutter.dart';

import 'receipt_viewer.dart';
import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/pay_accounts.dart';

/// "My fees": subscription validity, fee summary, payment history, and paying a due instalment
/// by uploading a payment screenshot (verified by the office).
class FeesBody extends StatefulWidget {
  const FeesBody({super.key});

  @override
  State<FeesBody> createState() => _FeesBodyState();
}

class _FeesBodyState extends State<FeesBody> {
  int _reload = 0;

  Future<Map<String, dynamic>> _load() async {
    final r = await Future.wait([
      Api.instance.get('/student/fees'),
      Api.instance.get('/student/payments'),
      Api.instance.get('/student/payment-accounts'),
      Session.instance.refresh(),
    ]);
    return {
      'fees': ((r[0] as Map)['data'] as List).cast<Map<String, dynamic>>(),
      'proofs': ((r[1] as Map)['data'] as List).cast<Map<String, dynamic>>(),
      'accounts': ((r[2] as Map)['data'] as List).cast<Map<String, dynamic>>(),
    };
  }

  Widget _subscription() {
    final u = Session.instance.user;
    final end = parseDate(u?['subscriptionEnd']);
    if (end == null) return const SizedBox.shrink();
    final days = end.difference(DateTime.now()).inDays;
    final soon = days <= 30;
    return Card(
      color: soon ? kTintAmber : kTintGreen,
      child: ListTile(
        leading: Icon(Icons.verified_user, color: soon ? const Color(0xFFD97706) : const Color(0xFF059669)),
        title: Text(tr('subscription'), style: const TextStyle(fontWeight: FontWeight.w800)),
        subtitle: Text('${tr('validFromTo', {'a': fmtDate(u?['subscriptionStart']), 'b': fmtDate(end)})}${days >= 0 ? '\n${tr('daysLeftN', {'n': '$days'})}' : ''}'),
        isThreeLine: days >= 0,
      ),
    );
  }

  Future<void> _pay(List<Map<String, dynamic>> accounts, num due) async {
    final done = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => _PayScreen(accounts: accounts, due: due)));
    if (done == true && mounted) setState(() => _reload++);
  }

  Razorpay? _rzp;
  String? _orderId;
  bool _paying = false;

  @override
  void dispose() {
    _rzp?.clear();
    super.dispose();
  }

  void _snack(String m) {
    if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(m)));
  }

  /// Razorpay checkout (UPI / cards / netbanking / card EMI). The server confirms the payment, never the app alone.
  Future<void> _payOnline(num due) async {
    if (_paying) return;
    setState(() => _paying = true);
    try {
      final cfg = (await Api.instance.get('/student/pay/config'))['data'] as Map;
      if (cfg['enabled'] != true) {
        _snack(tr('payNotReady'));
        setState(() => _paying = false);
        return;
      }
      final o = (await Api.instance.post('/student/pay/order', {'amount': due.toInt()}))['data'] as Map<String, dynamic>;
      _orderId = o['orderId'] as String;
      _rzp?.clear();
      _rzp = Razorpay()
        ..on(Razorpay.EVENT_PAYMENT_SUCCESS, _onSuccess)
        ..on(Razorpay.EVENT_PAYMENT_ERROR, _onError)
        ..on(Razorpay.EVENT_EXTERNAL_WALLET, (_) {});
      _rzp!.open({
        'key': o['keyId'],
        'order_id': o['orderId'],
        'amount': o['amount'],
        'currency': o['currency'],
        'name': o['name'],
        'description': o['description'],
        'prefill': {'name': o['prefill']?['name'], 'email': o['prefill']?['email'], 'contact': o['prefill']?['contact']},
        'theme': {'color': '#EA580C'},
        'retry': {'enabled': true, 'max_count': 2},
      });
    } on ApiException catch (e) {
      _snack(e.message);
      if (mounted) setState(() => _paying = false);
    }
  }

  Future<void> _onSuccess(PaymentSuccessResponse r) async {
    try {
      final res = await Api.instance.post('/student/pay/verify', {'orderId': r.orderId ?? _orderId, 'paymentId': r.paymentId, 'signature': r.signature});
      _snack(((res['data'] as Map)['status'] == 'paid') ? tr('payOk') : tr('payPending'));
    } on ApiException catch (e) {
      _snack(e.message);
    } finally {
      if (mounted) setState(() { _paying = false; _reload++; });
    }
  }

  void _onError(PaymentFailureResponse r) {
    _snack(tr('payFailed'));
    if (mounted) setState(() => _paying = false);
  }

  static Widget _kv(String k, String v, {Color? color}) => Expanded(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(k, style: TextStyle(fontSize: 12, color: kMuted)),
          const SizedBox(height: 2),
          Text(v, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800, color: color ?? kInk)),
        ]),
      );

  @override
  Widget build(BuildContext context) => AsyncView<Map<String, dynamic>>(
        key: ValueKey(_reload),
        load: _load,
        builder: (context, d) {
          final fees = d['fees'] as List<Map<String, dynamic>>;
          final proofs = d['proofs'] as List<Map<String, dynamic>>;
          final accounts = d['accounts'] as List<Map<String, dynamic>>;
          final due = fees.fold<num>(0, (a, f) => a + (f['dueAmount'] as num));
          return PageList(children: [
            _subscription(),
            if (fees.isEmpty) Padding(padding: const EdgeInsets.symmetric(vertical: 30), child: EmptyNote(tr('noFeeRecord'))),
            for (final f in fees) ...[
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      _kv(tr('netFee'), fmtMoney(f['netAmount'])),
                      _kv(tr('paid'), fmtMoney(f['paidAmount']), color: const Color(0xFF059669)),
                      _kv(tr('due'), fmtMoney(f['dueAmount']), color: (f['dueAmount'] as num) > 0 ? const Color(0xFFD97706) : const Color(0xFF059669)),
                    ]),
                    if (f['dueDate'] != null && (f['dueAmount'] as num) > 0) Padding(padding: const EdgeInsets.only(top: 10), child: Text('${tr('dueDate')}: ${fmtDate(f['dueDate'])}', style: TextStyle(color: kMuted))),
                    const Divider(height: 26),
                    Text(tr('payments'), style: const TextStyle(fontWeight: FontWeight.w700)),
                    const SizedBox(height: 6),
                    if ((f['payments'] as List).isEmpty) Text(tr('noPayments'), style: TextStyle(color: kMuted)),
                    for (final p in (f['payments'] as List).cast<Map<String, dynamic>>())
                      Padding(
                        padding: const EdgeInsets.symmetric(vertical: 4),
                        child: Row(children: [
                          Expanded(
                            child: Text(
                              [
                                '${fmtDate(p['date'])} · ${'${p['mode']}'.toUpperCase()}',
                                if ((p['receiptNo'] ?? '').toString().isNotEmpty) '${tr('receiptNo')} ${p['receiptNo']}',
                              ].join('\n'),
                              style: TextStyle(color: kMuted),
                            ),
                          ),
                          Text(fmtMoney(p['amount']), style: const TextStyle(fontWeight: FontWeight.w700)),
                          // every recorded payment is verified, so it always has a receipt
                          if ((p['receiptNo'] ?? '').toString().isNotEmpty)
                            IconButton(
                              tooltip: tr('viewReceipt'),
                              icon: const Icon(Icons.receipt_long, color: kOrange),
                              onPressed: () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ReceiptViewer(feeId: '${f['_id']}', paymentId: '${p['_id']}', receiptNo: '${p['receiptNo']}'))),
                            ),
                        ]),
                      ),
                  ]),
                ),
              ),
              const SizedBox(height: 10),
            ],
            if (fees.isNotEmpty && due > 0) ...[
              FilledButton.icon(
                onPressed: _paying ? null : () => _payOnline(due),
                icon: _paying ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.payments),
                label: Text(tr('payOnline')),
              ),
              Padding(padding: const EdgeInsets.fromLTRB(4, 6, 4, 14), child: Text(tr('payOnlineHint'), textAlign: TextAlign.center, style: TextStyle(fontSize: 12, color: kMuted))),
              OutlinedButton.icon(onPressed: () => _pay(accounts, due), icon: const Icon(Icons.qr_code_2), label: Text(tr('orPayQr'))),
            ],
            if (proofs.isNotEmpty) ...[
              SectionTitle(tr('submittedPayments')),
              for (final p in proofs)
                Card(
                  child: ListTile(
                    leading: Icon(
                      p['status'] == 'approved' ? Icons.check_circle : p['status'] == 'rejected' ? Icons.cancel : Icons.hourglass_top,
                      color: p['status'] == 'approved' ? const Color(0xFF059669) : p['status'] == 'rejected' ? Colors.red : const Color(0xFFD97706),
                    ),
                    title: Text(fmtMoney(p['amount']), style: const TextStyle(fontWeight: FontWeight.w800)),
                    subtitle: Text([
                      '${fmtDate(p['paidOn'])} · ${tr('pstatus_${p['status']}')}',
                      if ((p['remark'] ?? '').toString().isNotEmpty) '${p['remark']}',
                    ].join('\n')),
                    isThreeLine: (p['remark'] ?? '').toString().isNotEmpty,
                  ),
                ),
            ],
          ]);
        },
      );
}

class _PayScreen extends StatefulWidget {
  const _PayScreen({required this.accounts, required this.due});
  final List<Map<String, dynamic>> accounts;
  final num due;

  @override
  State<_PayScreen> createState() => _PayScreenState();
}

class _PayScreenState extends State<_PayScreen> {
  final _form = GlobalKey<FormState>();
  late final _amount = TextEditingController(text: '${widget.due.toInt()}');
  final _reference = TextEditingController();
  DateTime _paidOn = DateTime.now();
  String? _shot;
  String? _account;
  bool _busy = false;

  @override
  void dispose() {
    _amount.dispose();
    _reference.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_form.currentState!.validate()) return;
    if (_shot == null) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('attachShot'))));
      return;
    }
    setState(() => _busy = true);
    try {
      await Api.instance.postMultipart(
        '/student/payments',
        fields: {'amount': _amount.text.trim(), 'paidOn': _paidOn.toIso8601String(), 'reference': _reference.text.trim(), 'account': ?_account},
        files: {'screenshot': [_shot!]},
      );
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('submittedOk'))));
      Navigator.of(context).pop(true);
    } on ApiException catch (e) {
      if (mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
        appBar: AppBar(title: Text(tr('payFees')), backgroundColor: kBrand, foregroundColor: Colors.white),
        body: SingleChildScrollView(
          padding: const EdgeInsets.all(16),
          child: Form(
            key: _form,
            child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
              Text('${tr('balanceDue')}: ${fmtMoney(widget.due)}', style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800)),
              const SizedBox(height: 10),
              PayAccounts(accounts: widget.accounts, amount: num.tryParse(_amount.text)),
              if (widget.accounts.length > 1)
                DropdownButtonFormField<String>(
                  initialValue: _account,
                  decoration: InputDecoration(labelText: tr('paidTo')),
                  items: [for (final a in widget.accounts) DropdownMenuItem(value: a['_id'] as String, child: Text('${a['label']}'))],
                  onChanged: (v) => setState(() => _account = v),
                ),
              const SizedBox(height: 12),
              TextFormField(
                controller: _amount,
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                decoration: InputDecoration(labelText: tr('amountPaid'), prefixIcon: const Icon(Icons.currency_rupee)),
                validator: (v) {
                  final n = num.tryParse((v ?? '').trim()) ?? 0;
                  if (n < 1) return tr('enterAmount');
                  if (n > widget.due) return tr('amountTooMuch');
                  return null;
                },
              ),
              const SizedBox(height: 12),
              InkWell(
                onTap: () async {
                  final d = await showDatePicker(context: context, initialDate: _paidOn, firstDate: DateTime.now().subtract(const Duration(days: 90)), lastDate: DateTime.now());
                  if (d != null) setState(() => _paidOn = d);
                },
                child: InputDecorator(decoration: InputDecoration(labelText: tr('paymentDate'), prefixIcon: const Icon(Icons.event)), child: Text(DateFormat('d MMM y').format(_paidOn))),
              ),
              const SizedBox(height: 12),
              TextFormField(controller: _reference, decoration: InputDecoration(labelText: tr('txnId'), prefixIcon: const Icon(Icons.tag))),
              const SizedBox(height: 14),
              InkWell(
                onTap: () async {
                  final p = await pickFile(context, camera: false);
                  if (p != null) setState(() => _shot = p);
                },
                child: Container(
                  height: _shot == null ? 90 : 240,
                  clipBehavior: Clip.antiAlias,
                  decoration: BoxDecoration(color: kPeachSoft, borderRadius: BorderRadius.circular(12), border: Border.all(color: kPeachStrong)),
                  child: _shot == null
                      ? Center(child: Column(mainAxisSize: MainAxisSize.min, children: [const Icon(Icons.add_photo_alternate_outlined, color: kOrange), const SizedBox(height: 4), Text(tr('attachShotStar'))]))
                      : Image.file(File(_shot!), fit: BoxFit.contain),
                ),
              ),
              const SizedBox(height: 20),
              FilledButton(
                onPressed: _busy ? null : _submit,
                child: _busy ? const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5, color: Colors.white)) : Text(tr('submitVerify'), style: const TextStyle(fontSize: 16, fontWeight: FontWeight.w700)),
              ),
            ]),
          ),
        ),
      );
}
