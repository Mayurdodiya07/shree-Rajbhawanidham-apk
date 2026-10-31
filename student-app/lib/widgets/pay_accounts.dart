import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:image_picker/image_picker.dart';
import 'package:url_launcher/url_launcher.dart';

import '../core/config.dart';
import '../core/i18n.dart';
import '../core/theme.dart';

/// Bottom sheet to choose a photo (camera / gallery) and, when [allowPdf], a PDF. Returns the local file path.
Future<String?> pickFile(BuildContext context, {bool allowPdf = false, bool camera = true}) {
  return showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    builder: (ctx) => SafeArea(
      child: Column(mainAxisSize: MainAxisSize.min, children: [
        if (camera)
          ListTile(
            leading: const Icon(Icons.photo_camera, color: kOrange),
            title: Text(tr('takePhoto')),
            onTap: () async {
              final x = await ImagePicker().pickImage(source: ImageSource.camera, imageQuality: 85, maxWidth: 1800);
              if (ctx.mounted) Navigator.pop(ctx, x?.path);
            },
          ),
        ListTile(
          leading: const Icon(Icons.photo_library, color: kOrange),
          title: Text(tr('chooseGallery')),
          onTap: () async {
            final x = await ImagePicker().pickImage(source: ImageSource.gallery, imageQuality: 85, maxWidth: 1800);
            if (ctx.mounted) Navigator.pop(ctx, x?.path);
          },
        ),
        if (allowPdf)
          ListTile(
            leading: const Icon(Icons.picture_as_pdf, color: kOrange),
            title: Text(tr('choosePdf')),
            onTap: () async {
              final r = await FilePicker.pickFiles(type: FileType.custom, allowedExtensions: const ['pdf']);
              if (ctx.mounted) Navigator.pop(ctx, r.isEmpty ? null : r.first.path);
            },
          ),
      ]),
    ),
  );
}

/// The institute's QR codes / UPI IDs. Students cannot screenshot this app, so each account also has
/// "copy UPI ID" and "open UPI app" buttons.
class PayAccounts extends StatelessWidget {
  const PayAccounts({super.key, required this.accounts, this.amount});

  final List<Map<String, dynamic>> accounts;
  final num? amount;

  Future<void> _openUpi(BuildContext context, Map<String, dynamic> a) async {
    final uri = Uri(scheme: 'upi', host: 'pay', queryParameters: {
      'pa': '${a['upiId']}',
      'pn': '${a['holderName'] ?? a['label']}',
      if (amount != null && amount! > 0) 'am': '$amount',
      'cu': 'INR',
    });
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication).catchError((_) => false);
    if (!ok && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('pay_noUpiApp'))));
    }
  }

  @override
  Widget build(BuildContext context) {
    if (accounts.isEmpty) {
      return Text(tr('pay_none'), style: const TextStyle(color: kMuted));
    }
    return Column(children: [
      for (final a in accounts)
        Card(
          margin: const EdgeInsets.only(bottom: 10),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text('${a['label']}', style: const TextStyle(fontWeight: FontWeight.w800, fontSize: 15.5)),
              if ((a['holderName'] ?? '').toString().isNotEmpty) Text('${a['holderName']}', style: const TextStyle(color: kMuted)),
              if ((a['qrImage'] ?? '').toString().isNotEmpty) ...[
                const SizedBox(height: 10),
                Center(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(12),
                    child: Image.network(resolveUrl('${a['qrImage']}'), height: 220, fit: BoxFit.contain, errorBuilder: (_, _, _) => SizedBox(height: 60, child: Center(child: Text(tr('pay_qrNA'))))),
                  ),
                ),
              ],
              if ((a['upiId'] ?? '').toString().isNotEmpty) ...[
                const SizedBox(height: 10),
                Row(children: [
                  Expanded(child: SelectableText('${tr('upiId')}: ${a['upiId']}', style: const TextStyle(fontWeight: FontWeight.w700))),
                  IconButton(
                    tooltip: tr('pay_copyUpi'),
                    icon: const Icon(Icons.copy, size: 18),
                    onPressed: () {
                      Clipboard.setData(ClipboardData(text: '${a['upiId']}'));
                      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('pay_upiCopied'))));
                    },
                  ),
                ]),
                OutlinedButton.icon(onPressed: () => _openUpi(context, a), icon: const Icon(Icons.open_in_new, size: 18), label: Text(tr('pay_withUpi'))),
              ],
              if ((a['bankDetails'] ?? '').toString().isNotEmpty) ...[
                const SizedBox(height: 10),
                Text('${a['bankDetails']}', style: const TextStyle(height: 1.4)),
              ],
              if ((a['instructions'] ?? '').toString().isNotEmpty) ...[
                const SizedBox(height: 8),
                Text('${a['instructions']}', style: const TextStyle(color: kMuted, fontSize: 12.5, height: 1.4)),
              ],
            ]),
          ),
        ),
    ]);
  }
}
