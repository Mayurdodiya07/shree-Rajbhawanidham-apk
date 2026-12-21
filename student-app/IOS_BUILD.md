# iPhone (iOS) version of the student app

The same Flutter code builds the Android APK and the iPhone app. The `ios/` folder is set up:
- App name: **Rajbhavani Saraswati Dham**, bundle id **com.rajbhavani.rajbhavaniStudent**, iOS 15 or newer
- Permissions text for camera / photos (profile photo, admission documents, payment screenshots)
- Plain `http://` server addresses allowed (local WiFi testing). Before the App Store, move the server to https.
- App icons made from `assets/logo.png`

An iPhone app **cannot be built on Windows**. It needs a Mac with Xcode, or a cloud Mac (Codemagic).

## What you need
1. **Apple Developer account**: Rs ~8,700 / USD 99 per year, https://developer.apple.com/programs/
   Without it the app cannot be installed on students' iPhones (iPhones do not install files like an APK).
2. In App Store Connect, create the app with bundle id `com.rajbhavani.rajbhavaniStudent`.

## Way 1: Codemagic (no Mac needed)
1. Put the project in a Git repo (GitHub / GitLab / Bitbucket), private.
2. Sign up at https://codemagic.io and add the repo.
3. Teams -> Integrations -> App Store Connect: add an API key, name it `Rajbhavani App Store key`.
4. In `codemagic.yaml` (project root) set `API_URL` to the institute server.
5. Start the workflow **Student app - iOS (TestFlight)**. The build goes to TestFlight.
6. Students install **TestFlight** from the App Store and open your invite link (up to 10,000 testers),
   or submit the build for App Store review.

## Way 2: a Mac
```
cd student-app
flutter pub get
cd ios && pod install && cd ..
open ios/Runner.xcworkspace      # Xcode: Signing & Capabilities -> choose your Team
flutter build ipa --release --dart-define=API_URL=https://your-server
```
Upload `build/ios/ipa/*.ipa` with the Transporter app, then use TestFlight / App Store.

## Differences from Android
- Screenshot blocking (exam screens, offline lectures) works only on Android; iPhones cannot block screenshots.
- Push notifications need an iOS app in Firebase plus an APNs key; without it the in-app notification list still works.
- App Store review may ask about online fee payment (Razorpay) for course content.
