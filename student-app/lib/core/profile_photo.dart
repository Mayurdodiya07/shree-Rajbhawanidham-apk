import 'package:flutter/material.dart';
import 'package:image_cropper/image_cropper.dart';
import 'package:image_picker/image_picker.dart';

import 'api.dart';
import 'session.dart';
import 'theme.dart';

/// Pick (camera / gallery) -> crop to a square -> upload. Returns a message to show the user, or null if cancelled.
Future<String?> changeProfilePhoto(ImageSource source) async {
  final picked = await ImagePicker().pickImage(source: source, maxWidth: 2000, imageQuality: 92);
  if (picked == null) return null;

  final cropped = await ImageCropper().cropImage(
    sourcePath: picked.path,
    aspectRatio: const CropAspectRatio(ratioX: 1, ratioY: 1),
    compressFormat: ImageCompressFormat.jpg,
    compressQuality: 85,
    maxWidth: 800,
    maxHeight: 800,
    uiSettings: [
      AndroidUiSettings(
        toolbarTitle: 'Crop photo',
        toolbarColor: kBrand,
        toolbarWidgetColor: Colors.white,
        activeControlsWidgetColor: kOrange,
        statusBarLight: false,
        cropStyle: CropStyle.circle,
        initAspectRatio: CropAspectRatioPreset.square,
        lockAspectRatio: true,
        hideBottomControls: false,
        showCropGrid: true,
      ),
    ],
  );
  if (cropped == null) return null;

  final res = await Api.instance.postFile('/student/avatar', cropped.path);
  await Session.instance.updateUser(res['data'] as Map<String, dynamic>);
  return 'Profile photo updated';
}

Future<String> removeProfilePhoto() async {
  final res = await Api.instance.delete('/student/avatar');
  await Session.instance.updateUser(res['data'] as Map<String, dynamic>);
  return 'Profile photo removed';
}
