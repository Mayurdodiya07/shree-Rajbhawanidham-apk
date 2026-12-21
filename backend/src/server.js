require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const path = require('path');
const connectDB = require('./config/db');
const migrate = require('./utils/migrate');
const routes = require('./routes');
const { notFound, errorHandler } = require('./middleware/error');
const { fileGate, signResponses, stripSignatures } = require('./utils/fileAccess');

// Login tokens are only as safe as this secret: refuse a weak one in production, warn in development
const jwtSecret = process.env.JWT_SECRET || '';
if (jwtSecret.length < 32) {
  const msg = `JWT_SECRET is ${jwtSecret ? `only ${jwtSecret.length} characters` : 'missing'}; use at least 32 random characters (64 recommended).`;
  if (process.env.NODE_ENV === 'production') {
    console.error(`Refusing to start: ${msg}`);
    process.exit(1);
  }
  console.warn(`WARNING: ${msg}`);
}

const app = express();

const origins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map((s) => s.trim());

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: origins, credentials: true }));
app.use(compression());
// Razorpay signs the raw body, so this route must be registered before the JSON parser
app.post('/api/webhooks/razorpay', express.raw({ type: '*/*', limit: '1mb' }), require('./routes/razorpayWebhook'));
app.use(express.json({ limit: '5mb' }));
app.use(stripSignatures);
// morgan logs the URL: hide the signature of private file links
morgan.token('url', (req) => (req.originalUrl || req.url).replace(/([?&]s=)[A-Za-z0-9_-]+/, '$1***'));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

// Public images are served as before; private files need a signed link or a staff login (see utils/fileAccess.js)
app.use('/uploads', fileGate, express.static(path.join(__dirname, '..', 'uploads'), { dotfiles: 'deny', index: false }));
app.get('/api/health', (req, res) => res.json({ success: true, status: 'ok', time: new Date() }));
app.use('/api', signResponses, routes);
app.use(notFound);
app.use(errorHandler);

/** The first-install passwords were published in the README: remind the office until every staff account has changed them */
const warnDefaultPasswords = async () => {
  const User = require('./models/User');
  const staff = await User.find({ role: { $in: ['admin', 'teacher'] }, status: 'active' }).select('+password email');
  for (const u of staff) {
    for (const pw of ['Admin@123', 'Mentor@123']) {
      if (await u.comparePassword(pw)) console.warn(`WARNING: ${u.email} still uses a default password. Change it from Profile -> Change password.`);
    }
  }
};

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => migrate())
  .then(() => warnDefaultPasswords().catch(() => {}))
  .then(() => require('./services/currentAffairs').start().catch((e) => console.error('Current affairs setup failed:', e.message)))
  .then(() => {
    const server = app.listen(PORT, () => console.log(`API running on http://localhost:${PORT}`));
    // Node's default 5-minute request timeout would cut off big lecture uploads on a slow connection
    server.requestTimeout = 60 * 60 * 1000;
    server.headersTimeout = 65 * 1000;
  })
  .catch((err) => {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  });
