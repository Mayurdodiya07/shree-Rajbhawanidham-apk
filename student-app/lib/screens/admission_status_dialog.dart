import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/phone.dart';
import '../core/theme.dart';

/// "Where is my admission?": the candidate enters the mobile number used on the form.
Future<void> showAdmissionStatusDialog(BuildContext context) {
  final phone = TextEditingController();
  String? result;
  String? error;
  bool busy = false;
  return showDialog<void>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setState) => AlertDialog(
        title: Text(tr('adm_status')),
        content: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
          TextField(controller: phone, keyboardType: TextInputType.phone, decoration: InputDecoration(labelText: tr('adm_phone'))),
          if (result != null) Padding(padding: const EdgeInsets.only(top: 14), child: Text(result!, style: const TextStyle(fontWeight: FontWeight.w600, height: 1.4))),
          if (error != null) Padding(padding: const EdgeInsets.only(top: 14), child: Text(error!, style: const TextStyle(color: Color(0xFFB91C1C)))),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: Text(tr('adm_close'))),
          FilledButton(
            onPressed: busy
                ? null
                : () async {
                    setState(() {
                      busy = true;
                      result = null;
                      error = null;
                    });
                    try {
                      final res = await Api.instance.get('/public/admissions/status', query: {'phone': normalizePhone(phone.text.trim())});
                      final d = res['data'] as Map<String, dynamic>;
                      final st = {'pending': tr('adm_pending'), 'approved': tr('adm_approved'), 'rejected': tr('adm_rejected')}[d['status']] ?? '${d['status']}';
                      result = '${tr('adm_form', {'f': '${d['formNo']}', 'd': fmtDate(d['createdAt'])})}\n$st${(d['remark'] ?? '').toString().isNotEmpty ? '\n${tr('adm_note')}: ${d['remark']}' : ''}';
                    } on ApiException catch (e) {
                      error = e.message;
                    }
                    setState(() => busy = false);
                  },
            style: FilledButton.styleFrom(backgroundColor: kBrand),
            child: Text(tr('adm_check')),
          ),
        ],
      ),
    ),
  );
}
