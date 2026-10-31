const router = require('express').Router();
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { uploadDir } = require('../middleware/upload');
const M = require('../models');
const User = require('../models/User');
const { normalizePhone, isValidPhone } = require('../utils/phone');
const { ApiError, asyncHandler } = require('../utils/helpers');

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
