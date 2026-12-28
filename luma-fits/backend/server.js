require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

const { errorHandler, notFound } = require('./middleware/errorHandler');

const app = express();

// Render (and most PaaS hosts) sit behind a reverse proxy that sets X-Forwarded-For.
// Without this, express-rate-limit throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR because
// it can't safely tell whether that header is trustworthy. "1" trusts exactly one hop
// (Render's own proxy) rather than blindly trusting the whole chain.
app.set('trust proxy', 1);

// --- Security & core middleware ---
app.use(helmet());
app.use(compression());
app.use(cookieParser(process.env.COOKIE_SECRET));
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

const allowedOrigins = (process.env.FRONTEND_URL || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(cors({
  origin(origin, callback) {
    // CLI/server-to-server calls commonly omit Origin; browser origins must be allowlisted.
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    if (process.env.NODE_ENV !== 'production' && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) {
      return callback(null, true);
    }
    const err = new Error('Origin is not allowed by the server CORS policy');
    err.statusCode = 403;
    return callback(err);
  },
  credentials: true,
}));

// Rate limiting — protects auth & write-heavy endpoints from abuse
const limiter = rateLimit({
  windowMs: (Number(process.env.RATE_LIMIT_WINDOW_MINUTES) || 15) * 60 * 1000,
  max: Number(process.env.RATE_LIMIT_MAX_REQUESTS) || 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests, please try again later.' },
});
app.use('/api/', limiter);

// --- Routes ---
app.get('/api/health', (req, res) => res.json({ success: true, message: 'Luma Fits API is running' }));

app.use('/api/auth', require('./routes/authRoutes'));
app.use('/api/owner', require('./routes/ownerRoutes'));
app.use('/api/products', require('./routes/productRoutes'));
app.use('/api/sales', require('./routes/salesRoutes'));
app.use('/api/customers', require('./routes/customerRoutes'));
app.use('/api/expenses', require('./routes/expenseRoutes'));
app.use('/api/commissions', require('./routes/commissionRoutes'));
app.use('/api/dashboard', require('./routes/dashboardRoutes'));
app.use('/api/branches', require('./routes/branchRoutes'));
app.use('/api/notifications', require('./routes/notificationRoutes'));
app.use('/api/settings', require('./routes/settingsRoutes'));
app.use('/api/categories', require('./routes/categoryRoutes'));

app.use(notFound);
app.use(errorHandler);

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log('==================================================');
  console.log('LUMA FITS API BOOT MARKER: build-2026-07-19-authdebug');
  console.log(`Listening on port ${PORT}`);
  console.log('==================================================');
});

module.exports = app;
