import 'package:flutter/material.dart';
import 'package:image_picker/image_picker.dart';

import '../core/api.dart';
import '../core/format.dart';
import '../core/i18n.dart';
import '../core/phone.dart';
import '../core/profile_photo.dart';
import '../core/session.dart';
import '../core/theme.dart';
import '../widgets/async_view.dart';
import '../widgets/avatar.dart';
import '../widgets/brand.dart';
import 'batch_screen.dart';
import 'fees_screen.dart';

/// Profile fields that count towards "profile complete" (same list as the More screen card)
const kProfileFields = ['avatar', 'email', 'phone', 'address', 'guardianPhone', 'college', 'dob'];

int profileCompletion(Map<String, dynamic>? u) {
  if (u == null) return 0;
  final done = kProfileFields.where((f) => (u[f] ?? '').toString().isNotEmpty).length;
  return (done * 100 / kProfileFields.length).round();
}

/// "My Profile": the student's details (with edit), profile completion, the whole My Batch page (batch period,
/// course, content, documents) and My Fees (fee summary, payments, pay due), in three tabs.
class ProfileScreen extends StatelessWidget {
  const ProfileScreen({super.key, this.initialTab = 0, this.onOpenTab});
  final int initialTab; // 0 profile, 1 my batch, 2 fees
  /// switches the shell's bottom tab (1 roadmap, 2 tests, 3 study) from the batch shortcuts
  final void Function(int tab)? onOpenTab;

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 3,
      initialIndex: initialTab.clamp(0, 2),
      child: Scaffold(
        appBar: BrandAppBar(title: tr('myProfile')),
        body: Column(children: [
          const _Header(),
          Material(
            color: kSurface,
            child: TabBar(
              labelColor: kOrange,
              unselectedLabelColor: kMuted,
              indicatorColor: kOrange,
              labelStyle: const TextStyle(fontWeight: FontWeight.w800),
              tabs: [
                Tab(icon: const Icon(Icons.person_rounded, size: 20), text: tr('pf_tabProfile')),
                Tab(icon: const Icon(Icons.groups_rounded, size: 20), text: tr('myBatch')),
                Tab(icon: const Icon(Icons.receipt_long_rounded, size: 20), text: tr('myFees')),
              ],
            ),
          ),
          Expanded(
            child: TabBarView(children: [
              const _ProfileTab(),
              AsyncView<Map<String, dynamic>>(
                load: () async => (await Api.instance.get('/student/batch'))['data'] as Map<String, dynamic>,
                builder: (context, d) => ListView(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
                  children: [
                    BatchDetails(
                      data: d,
                      onOpenTab: (i) {
                        Navigator.of(context).pop();
                        onOpenTab?.call(i);
                      },
                    ),
                  ],
                ),
              ),
              const FeesBody(),
            ]),
          ),
        ]),
      ),
    );
  }
}

/// Photo, name, roll number and the completion bar; follows Session so edits show at once
class _Header extends StatelessWidget {
  const _Header();

  Future<void> _photo(BuildContext context) async {
    final hasPhoto = ((Session.instance.user?['avatar'] as String?) ?? '').isNotEmpty;
    final messenger = ScaffoldMessenger.of(context);
    Future<void> run(Future<String?> Function() job) async {
      try {
        final msg = await job();
        if (msg != null) messenger.showSnackBar(SnackBar(content: Text(msg)));
      } on ApiException catch (e) {
        messenger.showSnackBar(SnackBar(content: Text(e.message)));
      } catch (_) {
        messenger.showSnackBar(SnackBar(content: Text(tr('photoFailed'))));
      }
    }

    await showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        child: Column(mainAxisSize: MainAxisSize.min, children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
            child: Align(alignment: Alignment.centerLeft, child: Text(tr('profilePhoto'), style: const TextStyle(fontSize: 17, fontWeight: FontWeight.w800))),
          ),
          ListTile(leading: const Icon(Icons.photo_camera, color: kOrange), title: Text(tr('takePhoto')), onTap: () { Navigator.pop(ctx); run(() => changeProfilePhoto(ImageSource.camera)); }),
          ListTile(leading: const Icon(Icons.photo_library, color: kOrange), title: Text(tr('chooseGallery')), onTap: () { Navigator.pop(ctx); run(() => changeProfilePhoto(ImageSource.gallery)); }),
          if (hasPhoto)
            ListTile(
              leading: const Icon(Icons.delete_outline, color: Colors.red),
              title: Text(tr('removePhoto'), style: const TextStyle(color: Colors.red)),
              onTap: () { Navigator.pop(ctx); run(removeProfilePhoto); },
            ),
        ]),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) {
        final u = s.user ?? const {};
        final pct = profileCompletion(s.user);
        return Container(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 14),
          decoration: BoxDecoration(color: kPeachSoft),
          child: Row(children: [
            GestureDetector(
              onTap: () => _photo(context),
              child: Stack(clipBehavior: Clip.none, children: [
                const StudentAvatar(radius: 34),
                Positioned(
                  right: -2,
                  bottom: -2,
                  child: Container(
                    padding: const EdgeInsets.all(5),
                    decoration: BoxDecoration(color: kOrange, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)),
                    child: const Icon(Icons.camera_alt, size: 13, color: Colors.white),
                  ),
                ),
              ]),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(s.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: TextStyle(fontWeight: FontWeight.w900, fontSize: 18, color: kInk)),
                if ('${u['rollNo'] ?? ''}'.isNotEmpty) Text('${u['rollNo']}', style: TextStyle(color: kMuted, fontWeight: FontWeight.w600)),
                const SizedBox(height: 8),
                Row(children: [
                  Expanded(child: ClipRRect(borderRadius: BorderRadius.circular(4), child: LinearProgressIndicator(value: pct / 100, minHeight: 6, color: kOrange, backgroundColor: kPeachStrong))),
                  const SizedBox(width: 8),
                  Text(tr('profileComplete', {'p': '$pct'}), style: TextStyle(fontSize: 12, color: kMuted, fontWeight: FontWeight.w700)),
                ]),
              ]),
            ),
          ]),
        );
      },
    );
  }
}

class _ProfileTab extends StatelessWidget {
  const _ProfileTab();

  static String _label(String f) => tr('pf_$f');

  @override
  Widget build(BuildContext context) {
    final s = Session.instance;
    return ListenableBuilder(
      listenable: s,
      builder: (context, _) {
        final u = s.user ?? const <String, dynamic>{};
        String v(String k) => '${u[k] ?? ''}'.trim();
        final missing = kProfileFields.where((f) => v(f).isEmpty).toList();
        final gender = v('gender');
        Widget row(IconData icon, String label, String value) => ListTile(
              dense: true,
              leading: Icon(icon, color: kOrange, size: 20),
              title: Text(label, style: TextStyle(fontSize: 12, color: kMuted)),
              subtitle: Text(value.isEmpty ? '-' : value, style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: value.isEmpty ? kMuted : kInk)),
            );
        void edit() => Navigator.of(context).push(MaterialPageRoute(builder: (_) => const EditProfileScreen()));
        return ListView(
          padding: const EdgeInsets.fromLTRB(16, 14, 16, 28),
          children: [
            if (missing.isNotEmpty)
              Card(
                color: kPeachSoft,
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(tr('pf_completeTitle'), style: TextStyle(fontWeight: FontWeight.w900, color: kInk)),
                    const SizedBox(height: 8),
                    Wrap(spacing: 6, runSpacing: 6, children: [
                      for (final f in missing) Chip(visualDensity: VisualDensity.compact, side: BorderSide.none, backgroundColor: kSurface, label: Text(_label(f), style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700))),
                    ]),
                    const SizedBox(height: 6),
                    FilledButton.icon(onPressed: edit, icon: const Icon(Icons.edit_rounded, size: 18), label: Text(tr('editProfile'))),
                  ]),
                ),
              ),
            SectionTitle(tr('pf_account')),
            Card(
              child: Column(children: [
                row(Icons.badge_outlined, _label('rollNo'), v('rollNo')),
                row(Icons.phone_android_rounded, _label('phone'), v('phone')),
                row(Icons.event_available_rounded, _label('memberSince'), u['createdAt'] != null ? fmtDate(u['createdAt']) : ''),
                if (u['subscriptionEnd'] != null) row(Icons.verified_user_outlined, _label('validTill'), fmtDate(u['subscriptionEnd'])),
              ]),
            ),
            Padding(padding: const EdgeInsets.fromLTRB(4, 4, 4, 0), child: Text(tr('pf_officeNote'), style: TextStyle(fontSize: 12, color: kMuted))),
            Row(children: [
              Expanded(child: SectionTitle(tr('pf_personal'))),
              TextButton.icon(onPressed: edit, icon: const Icon(Icons.edit_rounded, size: 18), label: Text(tr('editProfile'))),
            ]),
            Card(
              child: Column(children: [
                row(Icons.email_outlined, _label('email'), v('email')),
                row(Icons.wc_rounded, _label('gender'), gender.isEmpty ? '' : tr('pf_g_$gender')),
                row(Icons.cake_outlined, _label('dob'), u['dob'] != null ? fmtDate(u['dob']) : ''),
                row(Icons.school_outlined, _label('college'), v('college')),
                row(Icons.menu_book_outlined, _label('course'), v('course')),
                row(Icons.workspace_premium_outlined, _label('education'), v('education')),
                row(Icons.location_city_rounded, _label('city'), v('city')),
                row(Icons.home_outlined, _label('address'), v('address')),
                row(Icons.place_outlined, _label('nativePlace'), v('nativePlace')),
                row(Icons.family_restroom_rounded, _label('guardianName'), v('guardianName')),
                row(Icons.contact_phone_outlined, _label('guardianPhone'), v('guardianPhone')),
              ]),
            ),
          ],
        );
      },
    );
  }
}

/// Edit the personal details a student may change (name, mobile number and batch stay with the office)
class EditProfileScreen extends StatefulWidget {
  const EditProfileScreen({super.key});

  @override
  State<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends State<EditProfileScreen> {
  static const _text = ['email', 'college', 'course', 'education', 'city', 'address', 'nativePlace', 'guardianName', 'guardianPhone'];
  final _form = GlobalKey<FormState>();
  late final Map<String, TextEditingController> _c = {for (final k in _text) k: TextEditingController(text: '${Session.instance.user?[k] ?? ''}')};
  late String _gender = '${Session.instance.user?['gender'] ?? ''}';
  late DateTime? _dob = parseDate(Session.instance.user?['dob']);
  bool _saving = false;

  @override
  void dispose() {
    for (final c in _c.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _pickDob() async {
    final now = DateTime.now();
    final d = await showDatePicker(
      context: context,
      initialDate: _dob ?? DateTime(now.year - 20),
      firstDate: DateTime(now.year - 70),
      lastDate: now,
    );
    if (d != null) setState(() => _dob = d);
  }

  Future<void> _save() async {
    if (!_form.currentState!.validate()) return;
    setState(() => _saving = true);
    try {
      final body = <String, dynamic>{
        for (final k in _text) k: _c[k]!.text.trim(),
        'gender': _gender,
        'dob': _dob == null ? null : DateTime.utc(_dob!.year, _dob!.month, _dob!.day).toIso8601String(),
      };
      body['guardianPhone'] = normalizePhone(body['guardianPhone'] as String);
      final res = await Api.instance.put('/auth/profile', body);
      await Session.instance.updateUser(res['data'] as Map<String, dynamic>);
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(tr('pf_saved'))));
      Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (!mounted) return;
      setState(() => _saving = false);
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(e.message)));
    }
  }

  @override
  Widget build(BuildContext context) {
    Widget field(String k, IconData icon, {TextInputType? type, int lines = 1, String? Function(String?)? validator}) => Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: TextFormField(
            controller: _c[k],
            keyboardType: type,
            maxLines: lines,
            validator: validator,
            decoration: InputDecoration(labelText: tr('pf_$k'), prefixIcon: Icon(icon)),
          ),
        );
    return Scaffold(
      appBar: BrandAppBar(title: tr('editProfile')),
      body: Form(
        key: _form,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 28),
          children: [
            Text(tr('pf_officeNote'), style: TextStyle(fontSize: 12.5, color: kMuted)),
            const SizedBox(height: 14),
            field('email', Icons.email_outlined, type: TextInputType.emailAddress, validator: (v) {
              final t = (v ?? '').trim();
              return t.isEmpty || RegExp(r'^[^@\s]+@[^@\s]+\.[^@\s]+$').hasMatch(t) ? null : tr('enterValidEmail');
            }),
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: DropdownButtonFormField<String>(
                initialValue: ['male', 'female', 'other'].contains(_gender) ? _gender : '',
                decoration: InputDecoration(labelText: tr('pf_gender'), prefixIcon: const Icon(Icons.wc_rounded)),
                items: [
                  const DropdownMenuItem(value: '', child: Text('-')),
                  for (final g in const ['male', 'female', 'other']) DropdownMenuItem(value: g, child: Text(tr('pf_g_$g'))),
                ],
                onChanged: (g) => setState(() => _gender = g ?? ''),
              ),
            ),
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: InkWell(
                onTap: _pickDob,
                child: InputDecorator(
                  decoration: InputDecoration(labelText: tr('pf_dob'), prefixIcon: const Icon(Icons.cake_outlined), suffixIcon: _dob == null ? null : IconButton(icon: const Icon(Icons.clear), onPressed: () => setState(() => _dob = null))),
                  child: Text(_dob == null ? '-' : fmtDate(_dob), style: const TextStyle(fontSize: 16)),
                ),
              ),
            ),
            field('college', Icons.school_outlined),
            field('course', Icons.menu_book_outlined),
            field('education', Icons.workspace_premium_outlined),
            field('city', Icons.location_city_rounded),
            field('address', Icons.home_outlined, lines: 3),
            field('nativePlace', Icons.place_outlined),
            field('guardianName', Icons.family_restroom_rounded),
            field('guardianPhone', Icons.contact_phone_outlined, type: TextInputType.phone, validator: (v) {
              final t = (v ?? '').trim();
              return t.isEmpty || isValidPhone(normalizePhone(t)) ? null : tr('reg_phoneErr');
            }),
            const SizedBox(height: 8),
            FilledButton.icon(
              onPressed: _saving ? null : _save,
              icon: _saving ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white)) : const Icon(Icons.save_rounded),
              label: Text(tr('save')),
            ),
          ],
        ),
      ),
    );
  }
}
