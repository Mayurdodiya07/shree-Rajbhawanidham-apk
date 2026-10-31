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

const app = express();

const origins = (process.env.CLIENT_URL || 'http://localhost:5173').split(',').map((s) => s.trim());

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(cors({ origin: origins, credentials: true }));
app.use(compression());
app.use(express.json({ limit: '5mb' }));
if (process.env.NODE_ENV !== 'test') app.use(morgan('dev'));

app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads')));
app.get('/api/health', (req, res) => res.json({ success: true, status: 'ok', time: new Date() }));
app.use('/api', routes);
app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => migrate())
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
