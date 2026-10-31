import 'package:flutter/material.dart';

import '../core/config.dart';

/// Lets the user point the app at a different server (for example after the PC's WiFi IP changed).
/// Returns true when the address was changed.
Future<bool> showServerDialog(BuildContext context) async {
  final controller = TextEditingController(text: ServerConfig.url);
  String? error;
  final changed = await showDialog<bool>(
    context: context,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setState) => AlertDialog(
        title: const Text('Server address'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text('Use the address of the computer running the server, for example 192.168.1.5:5000. Phone and computer must be on the same WiFi.', style: TextStyle(fontSize: 13)),
            const SizedBox(height: 12),
            TextField(
              controller: controller,
              keyboardType: TextInputType.url,
              autocorrect: false,
              decoration: InputDecoration(labelText: 'Server', errorText: error),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () async {
              await ServerConfig.save(null);
              if (ctx.mounted) Navigator.pop(ctx, true);
            },
            child: const Text('Reset'),
          ),
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(
            style: FilledButton.styleFrom(minimumSize: const Size(80, 42)),
            onPressed: () async {
              final v = ServerConfig.normalize(controller.text);
              if (v == null) {
                setState(() => error = 'Enter a valid address');
                return;
              }
              await ServerConfig.save(v);
              if (ctx.mounted) Navigator.pop(ctx, true);
            },
            child: const Text('Save'),
          ),
        ],
      ),
    ),
  );
  controller.dispose();
  return changed == true;
}
