# Shri Rajbhavani Saraswati Dham

GPSC Class 1-2 "Arambh Batch" platform.

| Folder | Stack | Run |
|---|---|---|
| backend | Node.js, Express 5, MongoDB (Mongoose) | cd backend; npm run dev (port 5000) |
| admin-panel | React 19, Vite, Tailwind 4, i18n (EN / GU / HI) | cd admin-panel; npm run dev (port 5180) |
| student-app | Flutter (Android first, iOS later) | cd student-app; flutter run (emulator) or flutter run --dart-define=API_URL=http://<PC-IP>:5000 (real phone) |

Staff accounts are managed in the admin panel (Staff). Passwords are never written in this file.
The backend prints a warning at startup while any staff account still uses a first-install password.

**Never run `npm run seed` on a database with real data: it deletes every collection first.**

## Security notes
- `JWT_SECRET` must be at least 32 random characters (the server refuses to start in production otherwise).
  Changing it logs everyone out once.
- Files under `/uploads`: public images (banners, pop-ups, batch covers, thumbnails, QR codes, settings files) are
  served openly. Everything else (admission documents, payment screenshots, profile photos, material files) needs a
  signed link, which the API adds automatically for logged-in users (`backend/src/utils/fileAccess.js`).
- Teachers have no access to fees, payments, admissions or settings; this is enforced by the API.


## Google login setup (one time)
1. Google Cloud Console -> APIs & Services -> Credentials -> Create credentials -> OAuth client ID -> Web application.
2. Authorized JavaScript origins: http://localhost:5180 (add your live admin URL later).
3. Copy the Client ID into backend/.env (GOOGLE_CLIENT_ID) and admin-panel/.env (VITE_GOOGLE_CLIENT_ID), then restart both.
4. Only e-mails that already exist in Staff/Students can sign in with Google. Accounts are never created automatically.

## Mobile numbers
Always stored as exactly 10 digits. Pasted values like "+91 98765 43210" are cleaned automatically (frontend and backend).

## Modules added (Nov 2026)
| Module | Admin panel | Student app | API |
|---|---|---|---|
| Attendance (daily, per batch; present / absent / leave; correction log; reports) | Attendance | More → Attendance | `/api/attendance/*`, `/api/student/attendance` |
| Assignments (batch or selected students, files, deadline, late tracking, marks + feedback, reports) | Assignments | More → Assignments | `/api/assignments*`, `/api/assignment-submissions/:id`, `/api/student/assignments*` |
| Admission enquiries (273 old registrations + 1 interview imported; follow-ups; convert to student; Aadhaar encrypted) | Admission enquiries (admin) | – | `/api/enquiries*` |
| Fee receipts (unique number per verified payment, PDF) | Fee receipts (admin) | My fees → receipt icon | `/api/receipts`, `/api/receipt-pdf/:fee/:payment` (signed link), `/api/student/receipts*` |
| Notifications (push + in-app inbox; automatic for notices, tests, materials, live classes, assignments, fees) | Notifications | More → Notifications | `/api/push*`, `/api/student/devices`, `/api/student/notifications` |

Teachers: academics, students, attendance, assignments, evaluation, mentor notes. A batch can have "Teachers in charge"
(Batches → edit); then only those teachers (and admins) can take its attendance / give it assignments. Teachers mark
only today's attendance; admins correct earlier days (every change is logged with a reason).

## Databases
- Development and testing use **`rajbhawanidham_test`** (backend/.env). The server warns when a non-production server is
  not on a `*_test` database and refuses to start in production on a `*_test` database.
- `npm run migrate:modules` – archives orphan fees/attempts, imports registrations/interviews as enquiries, numbers
  existing receipts. Re-runnable; refuses non-`_test` databases unless `--allow-production` is passed.
- `npm run verify:security` / `npm run verify:modules` – end-to-end checks (see the top of each script for options;
  write tests only run on a `*_test` database).

## Push notifications (Firebase) – configuration still needed
1. Create a Firebase project (a separate one for testing), add an Android app with package `com.rajbhavani.rajbhavani_student`.
2. Backend: Project settings → Service accounts → Generate key; save the JSON outside the repo and set
   `FIREBASE_SERVICE_ACCOUNT=<path>` in backend/.env (`FCM_DRY_RUN=true` validates without delivering).
3. App: build with the Android app's values (Project settings → Your apps):
   `flutter build apk --dart-define=FIREBASE_API_KEY=... --dart-define=FIREBASE_APP_ID=... --dart-define=FIREBASE_SENDER_ID=... --dart-define=FIREBASE_PROJECT_ID=...`
   Without these the app works normally; notifications are still listed in More → Notifications.

## Production deployment checklist
1. Back up the production database and `backend/uploads` + `backend/private`.
2. Set production `backend/.env`: `NODE_ENV=production`, production `MONGO_URI` (not `_test`), new 64-byte `JWT_SECRET`,
   `DATA_ENCRYPTION_KEY` (keep it forever – it decrypts Aadhaar numbers), `CLIENT_URL` = live admin URL.
3. Razorpay: live keys only in production `.env`; set the webhook to `https://<api>/api/webhooks/razorpay` (events
   payment.captured, payment.failed, order.paid, refund.processed) with `RAZORPAY_WEBHOOK_SECRET`.
4. Google login: add the live admin URL to the OAuth client's authorized origins; set both client-ID variables.
5. Firebase: production service account + production `--dart-define` values in the release build.
6. `npm ci` in backend and admin-panel; `npm run build` in admin-panel; deploy `admin-panel/dist`.
7. Run `node scripts/migrate-modules.js --allow-production` once (after the backup).
8. Change every staff password that is still a first-install password (the server prints a warning at start).
9. Build the release APK with `--dart-define=API_URL=https://<api>` (and `PROTECT_SCREEN=true` to block screenshots app-wide;
   exam screens are always protected).
