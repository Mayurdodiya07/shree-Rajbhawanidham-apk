/**
 * Who may open a file under /uploads.
 *
 * Public  - images that are meant to be seen by anyone: home banners, launch pop-ups, batch covers, subject images,
 *           live-class / material thumbnails, payment QR codes and any file used by the app / admission settings.
 *           Served exactly as before.
 * Private - everything else: admission photos and documents (Aadhaar, marksheets...), payment screenshots, profile
 *           photos, study material and batch document files, question images, and any file not (yet) linked to a
 *           public record. These need either
 *             - a signed link  /uploads/<name>?e=<expiry>&s=<signature>  (HMAC, expires), or
 *             - a staff login (Authorization: Bearer <token>).
 *
 * Signed links are added automatically to every JSON response sent to a logged-in user (see signResponses), and
 * removed again from anything sent back (see stripSignatures), so the database keeps storing the plain
 * "/uploads/<name>" path and every client (admin panel <img>, Flutter Image.network / video player) keeps working.
 */
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const DAY = 24 * 60 * 60;
const LINK_DAYS = 8; // a link stays valid 7-8 days (same as a login); it changes once a day so images still cache
const NAME = /^[A-Za-z0-9._-]+$/;

const key = () =>
  process.env.FILE_URL_SECRET || crypto.createHmac('sha256', String(process.env.JWT_SECRET || '')).update('rbsd-file-links').digest('hex');

const signature = (name, exp) => crypto.createHmac('sha256', key()).update(`${name}.${exp}`).digest('base64url').slice(0, 27);

/** "e=..&s=.." query that proves a link to <name> was handed out by this server (receipts, files) */
const signQuery = (name) => {
  const exp = (Math.floor(Date.now() / 1000 / DAY) + LINK_DAYS) * DAY;
  return `e=${exp}&s=${signature(name, exp)}`;
};

/** "/uploads/<name>" -> "/uploads/<name>?e=..&s=.." */
const signName = (name) => {
  const exp = (Math.floor(Date.now() / 1000 / DAY) + LINK_DAYS) * DAY;
  return `/uploads/${name}?e=${exp}&s=${signature(name, exp)}`;
};

const validSignature = (name, e, s) => {
  const exp = Number(e);
  if (!exp || exp < Date.now() / 1000 || typeof s !== 'string') return false;
  const want = Buffer.from(signature(name, exp));
  const got = Buffer.from(s);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
};

/* ---------- public file list (read from the database, cached briefly) ---------- */
const PUBLIC_FIELDS = [
  ['banners', ['image']],
  ['apppopups', ['image']],
  ['batches', ['banner']],
  ['subjects', ['image']],
  ['liveclasses', ['thumbnail']],
  ['materials', ['thumbnail']],
  ['paymentaccounts', ['qrImage']],
];
const UPLOAD_PATH = /\/uploads\/([A-Za-z0-9._-]+)/g;

let publicSet = new Set();
let loadedAt = 0;
let loading = null;

const collect = (value, out) => {
  if (typeof value === 'string') {
    for (const m of value.matchAll(UPLOAD_PATH)) out.add(m[1]);
  } else if (Array.isArray(value)) value.forEach((v) => collect(v, out));
  else if (value && typeof value === 'object' && !(value instanceof Date) && !value._bsontype) Object.values(value).forEach((v) => collect(v, out));
};

const loadPublic = async () => {
  const db = mongoose.connection.db;
  const out = new Set();
  await Promise.all(
    PUBLIC_FIELDS.map(async ([col, fields]) => {
      const rows = await db.collection(col).find({}, { projection: Object.fromEntries(fields.map((f) => [f, 1])) }).toArray();
      rows.forEach((r) => fields.forEach((f) => collect(r[f], out)));
    })
  );
  // every file used by the app / admission settings (rules PDF, logos...) is public: the admission form needs it before login
  (await db.collection('settings').find({}).toArray()).forEach((s) => collect(s.value, out));
  publicSet = out;
  loadedAt = Date.now();
};

/** Fresh for 15 s; a miss forces a reload at most every 3 s, so a banner saved a moment ago shows up right away */
const isPublic = async (name) => {
  const age = Date.now() - loadedAt;
  if (age > 15000 || (!publicSet.has(name) && age > 3000)) {
    loading = loading || loadPublic().finally(() => (loading = null));
    await loading;
  }
  return publicSet.has(name);
};

const isStaffToken = async (req) => {
  const h = req.headers.authorization || '';
  if (!h.startsWith('Bearer ')) return false;
  try {
    const p = jwt.verify(h.slice(7), process.env.JWT_SECRET);
    if (!['admin', 'teacher'].includes(p.role)) return false;
    const u = await mongoose.model('User').findById(p.id).select('role status');
    return !!u && u.status === 'active' && ['admin', 'teacher'].includes(u.role);
  } catch {
    return false;
  }
};

/** Mounted in front of express.static('/uploads') */
const fileGate = async (req, res, next) => {
  try {
    let name;
    try {
      name = decodeURIComponent(req.path.replace(/^\/+/, ''));
    } catch {
      name = '';
    }
    if (!NAME.test(name) || name.startsWith('.')) return res.status(404).json({ success: false, message: 'File not found' });
    if (validSignature(name, req.query.e, req.query.s) || (await isPublic(name)) || (await isStaffToken(req))) {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      return next();
    }
    res.setHeader('Cache-Control', 'no-store');
    return res.status(req.query.s ? 403 : 404).json({ success: false, message: req.query.s ? 'This link has expired. Please reopen the page.' : 'File not found' });
  } catch (e) {
    return next(e);
  }
};

/* ---------- add / remove signatures on API traffic ---------- */
const JSON_UPLOAD = /"\/uploads\/([A-Za-z0-9._-]+)"/g;

/**
 * Wraps res.json: when the request is from a logged-in user (or a route marked res.locals.signFiles, e.g. login),
 * every "/uploads/<name>" string in the response becomes a signed link. Other responses are untouched.
 */
const signResponses = (req, res, next) => {
  const json = res.json.bind(res);
  res.json = (body) => {
    if (!(req.user || res.locals.signFiles) || body == null) return json(body);
    const text = JSON.stringify(body);
    if (!text || !text.includes('"/uploads/')) return json(body);
    if (!res.get('Content-Type')) res.type('application/json');
    return res.send(text.replace(JSON_UPLOAD, (m, name) => `"${signName(name)}"`));
  };
  next();
};

const SIGNED = /^(\/uploads\/[A-Za-z0-9._-]+)\?e=\d+&s=[A-Za-z0-9_-]+$/;
const strip = (v) => {
  if (typeof v === 'string') {
    const m = v.match(SIGNED);
    return m ? m[1] : v;
  }
  if (Array.isArray(v)) return v.map(strip);
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    for (const k of Object.keys(v)) v[k] = strip(v[k]);
  }
  return v;
};

/** Signed links sent back by a client (e.g. an edit form) are stored as the plain path again */
const stripSignatures = (req, res, next) => {
  if (req.body && typeof req.body === 'object') req.body = strip(req.body);
  next();
};

module.exports = { fileGate, signResponses, stripSignatures, signName, signQuery, validSignature, isPublic };
