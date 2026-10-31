# Shri Rajbhavani Saraswati Dham

GPSC Class 1-2 "Arambh Batch" platform.

| Folder | Stack | Run |
|---|---|---|
| backend | Node.js, Express 5, MongoDB (Mongoose) | cd backend; npm run seed; npm run dev (port 5000) |
| admin-panel | React 19, Vite, Tailwind 4, i18n (EN / GU / HI) | cd admin-panel; npm run dev (port 5180) |
| student-app | Flutter (Android first, iOS later) | cd student-app; flutter run (emulator) or flutter run --dart-define=API_URL=http://<PC-IP>:5000 (real phone) |

Admin login: admin@rajbhavani.com / Admin@123 (change after first login)
Mentor login: mentor@rajbhavani.com / Mentor@123


## Google login setup (one time)
1. Google Cloud Console -> APIs & Services -> Credentials -> Create credentials -> OAuth client ID -> Web application.
2. Authorized JavaScript origins: http://localhost:5180 (add your live admin URL later).
3. Copy the Client ID into backend/.env (GOOGLE_CLIENT_ID) and admin-panel/.env (VITE_GOOGLE_CLIENT_ID), then restart both.
4. Only e-mails that already exist in Staff/Students can sign in with Google. Accounts are never created automatically.

## Mobile numbers
Always stored as exactly 10 digits. Pasted values like "+91 98765 43210" are cleaned automatically (frontend and backend).
