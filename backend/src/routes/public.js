const router = require('express').Router();
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { uploadDir } = require('../middleware/upload');
const M = require('../models');
const User = require('../models/User');
const { normalizePhone, isValidPhone } = require('../utils/phone');
const { ApiError, asyncHandler } = require('../utils/helpers');
const casteCheck = require('../services/casteCheck');

/**
 * Public API for the app's "New admission" flow: no login yet, so everything here is
 * rate-limited and only exposes what a prospective student needs to see.
 */

const submitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many submissions. Please try again later.' },
});

const ALLOWED = new Set(['.jpg', '.jpeg', '.png', '.webp', '.pdf']);
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadDir,
    filename: (req, file, cb) => cb(null, `adm-${Date.now()}-${crypto.randomBytes(5).toString('hex')}${path.extname(file.originalname).toLowerCase()}`),
  }),
  limits: { fileSize: 8 * 1024 * 1024, files: 10 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    if (!ALLOWED.has(ext)) return cb(new ApiError(400, 'Only JPG, PNG, WebP or PDF files are allowed'));
    cb(null, true);
  },
});

const url = (f) => `/uploads/${f.filename}`;

/* ---------- AI check of the leaving / caste / birth certificate while the form is filled ---------- */
const checkLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many document checks. Please try again later.' },
});
const checkUpload = multer({
  storage: multer.memoryStorage(), // only read by the AI, never stored
  limits: { fileSize: 8 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => (casteCheck.mimeOf(file.originalname) ? cb(null, true) : cb(new ApiError(400, 'Only JPG, PNG, WebP or PDF files are allowed'))),
});

/**
 * The app sends one certificate + the chosen caste right after the upload; the answer is shown on the form
 * ("AI-verified" in green). `token` ties the result to this exact file and caste, so a submission can carry it.
 */
router.post(
  '/admissions/check-document',
  checkLimiter,
  checkUpload.single('file'),
  asyncHandler(async (req, res) => {
    const caste = String(req.body.caste || '').trim();
    if (!caste) throw new ApiError(400, 'Select the caste / samaj first');
    if (!req.file) throw new ApiError(400, 'Attach the certificate');
    const result = await casteCheck.checkDocument({
      buffer: req.file.buffer,
      mimeType: casteCheck.mimeOf(req.file.originalname),
      caste,
      name: req.body.fullName,
      docTitle: req.body.docTitle,
    });
    const token = result.status === 'error' ? null : casteCheck.signResult(casteCheck.sha256(req.file.buffer), { ...result, checkedAt: result.checkedAt.toISOString() });
    const { model, ...shown } = result; // the model name is for the office only
    res.json({ success: true, data: { ...shown, token } });
  })
);

/** Pick the AI result for a new admission: the one checked in the app (when its token fits an uploaded file), else check now */
const attachAiCheck = async (adm, files, titles, tokens) => {
  const docs = (files || []).map((f, i) => ({ file: f, title: String(titles[i] || '').trim(), url: url(f) }));
  const checkable = docs.filter((d) => casteCheck.CHECKABLE.includes(d.title.toLowerCase()));
  if (!checkable.length) return;
  const rank = { verified: 0, partial: 1, mismatch: 2, not_found: 3, unreadable: 4 };
  let best = null;
  for (const d of checkable) {
    const hash = casteCheck.fileHash(d.file.path);
    for (const t of tokens) {
      const r = casteCheck.readToken(t, hash, adm.caste);
      if (r && (!best || rank[r.status] < rank[best.status])) best = { ...r, docTitle: d.title, docUrl: d.url, atForm: true };
    }
  }
  if (best) {
    await M.Admission.updateOne({ _id: adm._id }, { $set: { aiCheck: best } });
    return;
  }
  // nothing checked in the app (older app, AI was down...): check here in the background, best document first
  await M.Admission.updateOne({ _id: adm._id }, { $set: { aiCheck: { status: 'pending', caste: adm.caste } } });
  setImmediate(async () => {
    let result = null;
    for (const d of checkable.sort((a, b) => casteCheck.CHECKABLE.indexOf(a.title.toLowerCase()) - casteCheck.CHECKABLE.indexOf(b.title.toLowerCase()))) {
      const mimeType = casteCheck.mimeOf(d.file.filename);
      if (!mimeType) continue;
      // eslint-disable-next-line no-await-in-loop
      const r = await casteCheck.checkDocument({ buffer: fs.readFileSync(d.file.path), mimeType, caste: adm.caste, name: adm.fullName, docTitle: d.title });
      if (!result || (rank[r.status] ?? 9) < (rank[result.status] ?? 9)) result = { ...r, docUrl: d.url, atForm: false };
      if (r.status === 'verified') break;
    }
    await M.Admission.updateOne({ _id: adm._id }, { $set: { aiCheck: result || { status: 'error', caste: adm.caste, reason: 'No readable certificate file' } } }).catch(() => {});
  });
};

router.get(
  '/admission-info',
  asyncHandler(async (req, res) => {
    const [batches, accounts, setting] = await Promise.all([
      M.Batch.find({ status: { $in: ['active', 'upcoming'] } }).sort('-startDate').select('name totalFee'),
      M.PaymentAccount.find({ isActive: true }).sort('order'),
      M.Setting.findOne({ key: 'admission' }),
    ]);
    res.json({ success: true, data: { batches, accounts, rules: setting?.value || {} } });
  })
);

/** Support phone + hours for the sign-in screen (no login needed; only what the admin chose to publish) */
router.get(
  '/support-info',
  asyncHandler(async (req, res) => {
    const v = (await M.Setting.findOne({ key: 'app' }))?.value || {};
    res.json({ success: true, data: { supportPhone: v.supportPhone || '', supportHours: v.supportHours || '' } });
  })
);

router.post(
  '/admissions',
  submitLimiter,
  upload.fields([
    { name: 'photo', maxCount: 1 },
    { name: 'documents', maxCount: 6 },
    { name: 'screenshot', maxCount: 1 },
  ]),
  asyncHandler(async (req, res) => {
    const b = req.body;
    const files = req.files || {};
    const whatsapp = normalizePhone(b.whatsapp);
    if (!String(b.fullName || '').trim()) throw new ApiError(400, 'Enter the candidate’s full name');
    if (!isValidPhone(whatsapp)) throw new ApiError(400, 'Enter a valid 10-digit WhatsApp number');
    if (!b.batch) throw new ApiError(400, 'Choose a batch');
    if (b.rulesAccepted !== 'true' && b.rulesAccepted !== true) throw new ApiError(400, 'Please accept the rules and declaration');
    const amount = Number(b.amount);
    if (!amount || amount < 1) throw new ApiError(400, 'Enter the amount you paid');
    if (!files.screenshot?.[0]) throw new ApiError(400, 'Attach the payment screenshot');
    // compulsory on every new admission (the app checks the same before letting the candidate continue)
    if (!files.photo?.[0]) throw new ApiError(400, 'Attach the candidate’s passport photo');
    if (!String(b.caste || '').trim()) throw new ApiError(400, 'Select the caste / samaj');
    let docTitles = [];
    try {
      docTitles = JSON.parse(b.documentTitles || '[]');
    } catch {
      docTitles = [];
    }
    const uploaded = new Set((files.documents || []).map((f, i) => String(docTitles[i] || '').trim().toLowerCase()));
    // compulsory: Aadhaar card + at least one of leaving / caste / birth certificate (marksheet is optional)
    const missingDocs = [];
    if (!uploaded.has('aadhaar card')) missingDocs.push('Aadhaar card');
    if (!uploaded.has('leaving certificate') && !uploaded.has('caste certificate') && !uploaded.has('birth certificate')) missingDocs.push('Leaving, caste or birth certificate');
    if (missingDocs.length) throw new ApiError(400, `Upload these documents: ${missingDocs.join(', ')}`);

    const email = String(b.email || '').trim().toLowerCase() || undefined;
    if (await User.exists({ $or: [{ phone: whatsapp }, ...(email ? [{ email }] : [])] })) {
      throw new ApiError(409, 'An account already exists for this number or e-mail. Please sign in.');
    }
    if (await M.Admission.exists({ whatsapp, status: 'pending' })) {
      throw new ApiError(409, 'An admission for this number is already waiting for approval.');
    }

    let titles = [];
    try {
      titles = JSON.parse(b.documentTitles || '[]');
    } catch {
      /* titles are optional */
    }
    const adm = await M.Admission.create({
      batch: b.batch,
      photo: files.photo?.[0] && url(files.photo[0]),
      fullName: b.fullName,
      birthDate: b.birthDate || undefined,
      caste: b.caste,
      education: b.education,
      currentAddress: b.currentAddress,
      nativePlace: b.nativePlace,
      whatsapp,
      email,
      parentPhone1: normalizePhone(b.parentPhone1) || undefined,
      parentPhone2: normalizePhone(b.parentPhone2) || undefined,
      parentJob: b.parentJob,
      documents: (files.documents || []).map((f, i) => ({ title: titles[i] || f.originalname, url: url(f) })),
      rulesAccepted: true,
      rulesAcceptedAt: new Date(),
      payment: {
        account: b.account || undefined,
        amount,
        paidOn: b.paidOn || new Date(),
        reference: b.reference,
        screenshot: url(files.screenshot[0]),
      },
    });
    let tokens = [];
    try {
      tokens = [].concat(JSON.parse(b.aiCheckTokens || '[]')).filter((t) => typeof t === 'string').slice(0, 6);
    } catch {
      tokens = [];
    }
    await attachAiCheck(adm, files.documents, titles, tokens).catch(() => {}); // a helper only: never fails the submission
    res.status(201).json({
      success: true,
      message: 'Admission submitted',
      data: { formNo: adm.formNo, status: adm.status },
    });
  })
);

/** "Where is my admission?" - the candidate types the WhatsApp number used on the form */
router.get(
  '/admissions/status',
  submitLimiter,
  asyncHandler(async (req, res) => {
    const phone = normalizePhone(req.query.phone);
    if (!isValidPhone(phone)) throw new ApiError(400, 'Enter a valid 10-digit mobile number');
    const adm = await M.Admission.findOne({ whatsapp: phone }).sort('-createdAt').select('formNo status remark createdAt');
    if (!adm) throw new ApiError(404, 'No admission found for this number');
    res.json({ success: true, data: adm });
  })
);

module.exports = router;
