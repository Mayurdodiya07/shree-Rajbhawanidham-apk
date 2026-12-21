const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { OAuth2Client } = require('google-auth-library');
const User = require('../models/User');
const { normalizePhone, isValidPhone, looksLikePhone } = require('../utils/phone');
const { signToken, protect } = require('../middleware/auth');
const { ApiError, asyncHandler } = require('../utils/helpers');

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many login attempts. Please try again later.' },
});

router.post(
  '/login',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const raw = String(req.body.identifier || req.body.email || '').trim().toLowerCase();
    const identifier = looksLikePhone(raw) ? normalizePhone(raw) : raw;
    const password = String(req.body.password || '');
    if (!identifier || !password) throw new ApiError(400, 'Enter your email/phone and password');
    if (looksLikePhone(raw) && !isValidPhone(identifier)) throw new ApiError(400, 'Enter a valid 10-digit mobile number');

    const user = await User.findOne({ $or: [{ email: identifier }, { phone: identifier }] }).select('+password');
    if (!user || !(await user.comparePassword(password))) throw new ApiError(401, 'Invalid credentials');
    if (user.status !== 'active') throw new ApiError(403, 'Your account is inactive. Contact the administrator.');

    if (user.subscriptionExpired()) throw new ApiError(403, 'Your subscription has expired. Please contact the institute office to renew.');

    user.lastLoginAt = new Date();
    await user.save();
    res.locals.signFiles = true; // the user's photo link in this response is signed (see utils/fileAccess.js)
    res.json({ success: true, message: 'Logged in', data: { token: signToken(user), user } });
  })
);

/**
 * Google sign-in: the ID token is verified with Google and must belong to an
 * EXISTING active account (matched by e-mail). Accounts are never auto-created.
 */
let googleClient;
router.post(
  '/google',
  loginLimiter,
  asyncHandler(async (req, res) => {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) throw new ApiError(503, 'Google sign-in is not configured on the server');
    const credential = String(req.body.credential || '');
    if (!credential) throw new ApiError(400, 'Missing Google credential');

    googleClient = googleClient || new OAuth2Client(clientId);
    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: clientId });
      payload = ticket.getPayload();
    } catch {
      throw new ApiError(401, 'Google sign-in failed. Please try again.');
    }
    if (!payload?.email || !payload.email_verified) throw new ApiError(401, 'Your Google e-mail is not verified');

    const user = await User.findOne({ email: payload.email.toLowerCase() });
    if (!user) throw new ApiError(403, `No account found for ${payload.email}. Ask the administrator to add you first.`);
    if (user.status !== 'active') throw new ApiError(403, 'Your account is inactive. Contact the administrator.');

    if (!user.avatar && payload.picture) user.avatar = payload.picture;
    user.lastLoginAt = new Date();
    await user.save();
    res.locals.signFiles = true; // the user's photo link in this response is signed (see utils/fileAccess.js)
    res.json({ success: true, message: 'Logged in', data: { token: signToken(user), user } });
  })
);

router.get('/me', protect, (req, res) => res.json({ success: true, data: req.user }));

router.put(
  '/profile',
  protect,
  asyncHandler(async (req, res) => {
    const { name, phone, email, language, avatar } = req.body;
    if (name !== undefined) req.user.name = name;
    if (phone !== undefined) req.user.phone = normalizePhone(phone) || undefined;
    if (email !== undefined) req.user.email = email || undefined;
    if (language) req.user.language = language;
    if (avatar !== undefined) req.user.avatar = avatar;
    // personal details the student may keep up to date from the app (name / phone / batch stay with the office)
    const TEXT = ['address', 'city', 'college', 'course', 'education', 'guardianName', 'nativePlace'];
    TEXT.forEach((k) => {
      if (req.body[k] !== undefined) req.user[k] = String(req.body[k] || '').trim().slice(0, 300) || undefined;
    });
    if (req.body.guardianPhone !== undefined) req.user.guardianPhone = normalizePhone(req.body.guardianPhone) || undefined;
    if (req.body.gender !== undefined && ['male', 'female', 'other', ''].includes(req.body.gender)) req.user.gender = req.body.gender;
    if (req.body.dob !== undefined) {
      const d = req.body.dob ? new Date(req.body.dob) : null;
      if (d && (Number.isNaN(d.getTime()) || d > new Date())) throw new ApiError(400, 'Enter a valid date of birth');
      req.user.dob = d || undefined;
    }
    await req.user.save();
    res.json({ success: true, message: 'Profile updated', data: req.user });
  })
);

router.put(
  '/password',
  protect,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    if (!newPassword || String(newPassword).length < 6) throw new ApiError(400, 'New password must be at least 6 characters');
    const user = await User.findById(req.user._id).select('+password');
    if (!(await user.comparePassword(String(currentPassword || '')))) throw new ApiError(400, 'Current password is incorrect');
    user.password = newPassword;
    await user.save();
    res.json({ success: true, message: 'Password changed successfully' });
  })
);

module.exports = router;
