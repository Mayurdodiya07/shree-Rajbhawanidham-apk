import 'package:flutter/material.dart';

import '../core/api.dart';
import '../core/i18n.dart';
import '../core/prefs.dart';
import '../core/push.dart';
import '../core/reminders.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/brand.dart';
import '../widgets/ui_kit.dart';

/// Personalisation: theme (light / dark / system), language, text size, notification categories, study reminders.
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  List<String>? _muted;
  List<String> _categories = const [];
  String? _error;

  @override
  void initState() {
    super.initState();
    _loadPrefs();
  }

  Future<void> _loadPrefs() async {
    try {
      final r = (await Api.instance.get('/student/prefs'))['data'] as Map<String, dynamic>;
      if (!mounted) return;
      setState(() {
        _muted = (r['mutedNotifications'] as List).cast<String>();
        _categories = (r['categories'] as List).cast<String>();
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    }
  }

  Future<void> _toggleCategory(String c, bool on) async {
    final before = List<String>.from(_muted!);
    setState(() => on ? _muted!.remove(c) : _muted!.add(c));
    try {
      await Api.instance.put('/student/prefs', {'mutedNotifications': _muted});
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _muted = before);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  Future<void> _pickStudyTime() async {
    final m = AppPrefs.instance.studyReminderMinutes ?? 18 * 60;
    final t = await showTimePicker(context: context, initialTime: TimeOfDay(hour: m ~/ 60, minute: m % 60), helpText: tr('studyReminderTime'));
    if (t == null) return;
    final granted = await Reminders.askPermission();
    await AppPrefs.instance.setStudyReminder(t.hour * 60 + t.minute);
    await Reminders.planDaily();
    if (!granted && mounted) ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('notificationsBlocked'))));
  }

  @override
  Widget build(BuildContext context) {
    final p = AppPrefs.instance;
    final s = Session.instance;
    return Scaffold(
      appBar: BrandAppBar(title: tr('settings')),
      body: ListenableBuilder(
        listenable: Listenable.merge([p, s]),
        builder: (context, _) => ListView(padding: const EdgeInsets.fromLTRB(kGap, 4, kGap, 32), children: [
          MenuGroup(title: tr('appearance'), children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(14, 12, 14, 12),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(tr('theme'), style: TextStyle(fontWeight: FontWeight.w700, color: kInk)),
                const SizedBox(height: 8),
                SizedBox(
                  width: double.infinity,
                  child: SegmentedButton<ThemeMode>(
                    showSelectedIcon: false,
                    segments: [
                      ButtonSegment(value: ThemeMode.light, icon: const Icon(Icons.light_mode_outlined), label: Text(tr('themeLight'))),
                      ButtonSegment(value: ThemeMode.dark, icon: const Icon(Icons.dark_mode_outlined), label: Text(tr('themeDark'))),
                      ButtonSegment(value: ThemeMode.system, icon: const Icon(Icons.settings_suggest_outlined), label: Text(tr('themeSystem'))),
                    ],
                    selected: {p.themeMode},
                    onSelectionChanged: (v) => p.setThemeMode(v.first),
                  ),
                ),
                const SizedBox(height: 16),
                Text(tr('textSize'), style: TextStyle(fontWeight: FontWeight.w700, color: kInk)),
                Row(children: [
                  const Text('A', style: TextStyle(fontSize: 13)),
                  Expanded(child: Slider(value: p.textScale, min: 0.9, max: 1.3, divisions: 4, label: '${(p.textScale * 100).round()}%', onChanged: p.setTextScale)),
                  const Text('A', style: TextStyle(fontSize: 20, fontWeight: FontWeight.w700)),
                ]),
              ]),
            ),
          ]),
          MenuGroup(title: tr('language'), children: [
            RadioGroup<String>(
              groupValue: s.lang,
              onChanged: (v) => s.setLang(v!),
              child: Column(children: [for (final l in const [('en', 'English'), ('gu', 'ગુજરાતી'), ('hi', 'हिन्दी')]) RadioListTile<String>(value: l.$1, title: Text(l.$2))]),
            ),
          ]),
          MenuGroup(title: tr('reminders'), children: [
            SwitchListTile(
              title: Text(tr('remindersOn')),
              subtitle: Text(tr('remindersOnSub')),
              value: p.remindersOn,
              onChanged: (v) async {
                if (v) await Reminders.askPermission();
                await p.setRemindersOn(v);
                await Reminders.refresh();
              },
            ),
            ListTile(
              leading: const Icon(Icons.alarm_rounded),
              title: Text(tr('dailyStudyReminder')),
              subtitle: Text(p.studyReminderMinutes == null ? tr('off') : TimeOfDay(hour: p.studyReminderMinutes! ~/ 60, minute: p.studyReminderMinutes! % 60).format(context)),
              trailing: p.studyReminderMinutes == null
                  ? const Icon(Icons.chevron_right_rounded)
                  : IconButton(tooltip: tr('turnOff'), icon: const Icon(Icons.close), onPressed: () async {
                      await p.setStudyReminder(null);
                      await Reminders.planDaily();
                    }),
              onTap: p.remindersOn ? _pickStudyTime : null,
            ),
          ]),
          MenuGroup(title: tr('pushCategories'), children: [
            if (!pushConfigured)
              Padding(padding: const EdgeInsets.fromLTRB(14, 12, 14, 4), child: Text(tr('pushNotSetUp'), style: TextStyle(color: kMuted, fontSize: 12.5))),
            if (_error != null) ListTile(leading: const Icon(Icons.cloud_off_rounded), title: Text(_error!), trailing: TextButton(onPressed: _loadPrefs, child: Text(tr('tryAgain')))),
            if (_muted == null && _error == null) const Padding(padding: EdgeInsets.all(16), child: Center(child: CircularProgressIndicator())),
            if (_muted != null)
              for (final c in _categories)
                SwitchListTile(dense: true, title: Text(tr('push_$c')), value: !_muted!.contains(c), onChanged: (v) => _toggleCategory(c, v)),
            Padding(padding: const EdgeInsets.fromLTRB(14, 4, 14, 12), child: Text(tr('pushCategoriesNote'), style: TextStyle(color: kMuted, fontSize: 12))),
          ]),
        ]),
      ),
    );
  }
}
