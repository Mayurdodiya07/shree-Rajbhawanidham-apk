/**
 * Push notifications through Firebase Cloud Messaging (HTTP v1 API).
 *
 * Configuration (backend/.env):
 *   FIREBASE_SERVICE_ACCOUNT  path to the service-account JSON of the Firebase project
 *   FCM_DRY_RUN=true          FCM validates every message but delivers nothing (use for testing)
 * Without a service account nothing is sent, but every notification is still stored, so students see it in the
 * app's notification list and the office sees it in the history (status "not_configured").
 *
 * Every send creates one Notification document (history + in-app inbox). Text is sent in each device's language.
 */
const fs = require('fs');
const path = require('path');
const M = require('../models');

let auth = null;
let projectId = null;
let configError = null;

const serviceAccount = () => {
  const p = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!p) return null;
  const full = path.isAbsolute(p) ? p : path.join(__dirname, '..', '..', p);
  try {
    return JSON.parse(fs.readFileSync(full, 'utf8'));
  } catch (e) {
    configError = `Cannot read FIREBASE_SERVICE_ACCOUNT (${e.message})`;
    return null;
  }
};

const client = () => {
  if (auth) return auth;
  const sa = serviceAccount();
  if (!sa) return null;
  const { GoogleAuth } = require('google-auth-library');
  projectId = sa.project_id;
  auth = new GoogleAuth({ credentials: sa, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] });
  return auth;
};

const status = () => {
  const c = client();
  return { configured: !!c, projectId: c ? projectId : null, dryRun: process.env.FCM_DRY_RUN === 'true', error: c ? null : configError };
};

const pick = (l10n, lang) => (l10n && (l10n[lang] || l10n.en)) || '';

/** Students a target points at (active accounts only) */
const recipients = async (target = {}) => {
  const filter = { role: 'student', status: 'active' };
  if (target.kind === 'batch' && target.batch) filter.batch = target.batch;
  if (target.kind === 'students') filter._id = { $in: target.students || [] };
  return M.User.find(filter).select('_id devices language mutedNotifications');
};

/** Sends one message to one device. Returns { ok } or { ok: false, code, message, dead } */
const sendOne = async (accessToken, token, message, dryRun) => {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ validate_only: !!dryRun, message: { token, ...message } }),
  });
  if (res.ok) return { ok: true };
  const j = await res.json().catch(() => ({}));
  const code = j?.error?.details?.find((d) => d.errorCode)?.errorCode || j?.error?.status || String(res.status);
  return { ok: false, code, message: j?.error?.message || `HTTP ${res.status}`, dead: ['UNREGISTERED', 'INVALID_ARGUMENT', 'NOT_FOUND'].includes(code) };
};

/**
 * Creates the notification record and delivers it. Never throws for delivery problems (they are recorded).
 * @param {object} n { type, title:{en,gu,hi}, body:{en,gu,hi}, target:{kind,batch,students}, data:{route,id}, auto, createdBy }
 */
const notify = async (n) => {
  const doc = await M.Notification.create({ ...n, status: 'queued' });
  try {
    const users = await recipients(doc.target);
    // a student who switched this category off still gets it in the in-app inbox, just no push on the phone
    const devices = users.filter((u) => !(u.mutedNotifications || []).includes(doc.type)).flatMap((u) => (u.devices || []).map((d) => ({ user: u._id, token: d.token, lang: d.lang || u.language || 'en' })));
    doc.stats = { recipients: users.length, devices: devices.length, success: 0, failure: 0 };
    const c = client();
    if (!c) {
      doc.status = 'not_configured';
    } else if (!devices.length) {
      doc.status = 'no_devices';
    } else {
      const t = await c.getAccessToken();
      const accessToken = typeof t === 'string' ? t : t?.token;
      const dryRun = process.env.FCM_DRY_RUN === 'true';
      doc.dryRun = dryRun;
      const errors = {};
      const dead = [];
      // small batches so a large audience does not open hundreds of sockets at once
      for (let i = 0; i < devices.length; i += 50) {
        const part = devices.slice(i, i + 50);
        const results = await Promise.all(
          part.map((d) =>
            sendOne(accessToken, d.token, {
              notification: { title: pick(doc.title, d.lang), body: pick(doc.body, d.lang) },
              data: { type: doc.type, route: doc.data?.route || '', id: doc.data?.id || '', notificationId: String(doc._id) },
              android: { priority: 'high', notification: { channel_id: 'rbsd_general', sound: 'default' } },
            }, dryRun).catch((e) => ({ ok: false, code: 'NETWORK', message: e.message }))
          )
        );
        results.forEach((r, k) => {
          if (r.ok) doc.stats.success += 1;
          else {
            doc.stats.failure += 1;
            const e = (errors[r.code] = errors[r.code] || { code: r.code, message: r.message, count: 0 });
            e.count += 1;
            if (r.dead) dead.push(part[k]);
          }
        });
      }
      doc.failures = Object.values(errors);
      doc.status = doc.stats.failure === 0 ? 'sent' : doc.stats.success ? 'partial' : 'failed';
      // forget tokens Firebase says no longer exist (app uninstalled / reinstalled)
      for (const d of dead) await M.User.updateOne({ _id: d.user }, { $pull: { devices: { token: d.token } } });
    }
    doc.sentAt = new Date();
  } catch (e) {
    doc.status = 'failed';
    doc.failures = [{ code: 'ERROR', message: e.message, count: 1 }];
    console.error('Push notification failed:', e.message);
  }
  await doc.save();
  return doc;
};

/** Fire-and-forget helper for automatic notifications (new test, notice...): never blocks or breaks the request */
const notifyLater = (n) => {
  setImmediate(() => notify({ auto: true, ...n }).catch((e) => console.error('Auto notification failed:', e.message)));
};

/** Notifications a student can see in the app (newest first) */
const inboxFilter = (user) => ({
  status: { $ne: 'queued' },
  $or: [
    { 'target.kind': 'all' },
    ...(user.batch ? [{ 'target.kind': 'batch', 'target.batch': user.batch }] : []),
    { 'target.kind': 'students', 'target.students': user._id },
  ],
});

module.exports = { notify, notifyLater, status, inboxFilter, recipients };
