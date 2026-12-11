const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');
const compression = require('compression');
const { rateLimit } = require('express-rate-limit');
require('dotenv').config({ path: require('path').join(__dirname, '.env') });

const app = express();
const PORT = process.env.PORT || 5000;

// Trust Vercel / reverse proxy headers for secure client IP detection
app.set('trust proxy', 1);

// Normalize URL for Vercel Serverless Function rewrites
app.use((req, res, next) => {
  if (req.url.startsWith('/api/index.js') || req.url.startsWith('/index.js') || req.url.startsWith('/api/index')) {
    const rawPath = req.query && (req.query['0'] || req.query.match || req.query.path);
    if (rawPath) {
      req.url = '/api/' + String(rawPath).replace(/^\//, '');
    } else {
      const stripped = req.url.replace(/^(\/api)?\/index(\.js)?/, '');
      req.url = stripped ? ('/api' + stripped) : '/api';
    }
  }
  next();
});

// =============================================
// MIDDLEWARE
// =============================================
app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(compression());
app.use(morgan('combined'));
app.use(cors({
  origin: true, // Allow all origins (localhost, Vercel deployments, mobile devices)
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));

// Serverless & standard body parsing support
// Handles pre-parsed objects, Buffers, raw JSON strings (from @vercel/node), or readable streams
app.use((req, res, next) => {
  if (Buffer.isBuffer(req.body)) {
    try {
      const str = req.body.toString('utf8').trim();
      req.body = str ? JSON.parse(str) : {};
    } catch (_) {
      req.body = {};
    }
    return next();
  }
  if (typeof req.body === 'string') {
    try {
      const str = req.body.trim();
      req.body = str ? JSON.parse(str) : {};
    } catch (_) {
      req.body = {};
    }
    return next();
  }
  if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
    return next();
  }
  express.json({ limit: '10mb' })(req, res, (err) => {
    if (err) return next(err);
    express.urlencoded({ extended: true, limit: '10mb' })(req, res, next);
  });
});

// Global API rate limiter (generous - prevents abuse but not normal use)
const limiter = rateLimit({
  windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: parseInt(process.env.RATE_LIMIT_MAX) || 500,
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: { success: false, message: 'Too many requests, please try again later.' },
  skip: (req) => {
    if (req.method === 'OPTIONS') return true;
    // Skip global limit in development (login limiter still applies)
    if (process.env.NODE_ENV !== 'production') return true;
    return false;
  },
});
app.use('/api/', limiter);

// Strict brute-force limiter — ONLY for POST /api/auth/login
// Tracks by IP. 30 failed login attempts per 15 mins per IP.
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  skipSuccessfulRequests: true, // only count FAILED login attempts
  skip: (req) => req.method === 'OPTIONS', // Never block CORS preflight
  validate: false,
  message: {
    success: false,
    message: 'Too many login attempts from this IP. Please wait 15 minutes before trying again.',
    retryAfter: 15
  },
});

// Lenient limiter for /me and /change-password (called frequently by the app)
const sessionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 300, // very generous — page refresh, tab focus, etc.
  standardHeaders: true,
  legacyHeaders: false,
  validate: false,
  message: { success: false, message: 'Too many session requests. Please try again shortly.' },
  skip: (req) => req.method === 'OPTIONS',
});

// =============================================
// ROUTES
// =============================================
const authRoutes = require('./routes/auth');
const studentRoutes = require('./routes/student');
const facultyRoutes = require('./routes/faculty');
const adminRoutes = require('./routes/admin');
const feeRoutes = require('./routes/fees');
const attendanceRoutes = require('./routes/attendance');
const examRoutes = require('./routes/exams');
const hostelRoutes = require('./routes/hostel');
const noDuesRoutes = require('./routes/nodues');
const gatePassRoutes = require('./routes/gatepass');
const notificationRoutes = require('./routes/notifications');
const dashboardRoutes = require('./routes/dashboard');
const workflowRoutes = require('./routes/workflow');
const applicationRoutes = require('./routes/applications');
const libraryRoutes = require('./routes/library');
const path = require('path');

app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

const mountRoutes = (prefix = '/api') => {
  app.use(`${prefix}/auth/login`, loginLimiter);   // Strict brute-force on login only
  app.use(`${prefix}/auth`, sessionLimiter);        // Lenient for /me, /change-password, etc.
  app.use(`${prefix}/auth`, authRoutes);
  app.use(`${prefix}/students`, studentRoutes);
  app.use(`${prefix}/faculty`, facultyRoutes);
  app.use(`${prefix}/admin`, adminRoutes);
  app.use(`${prefix}/fees`, feeRoutes);
  app.use(`${prefix}/attendance`, attendanceRoutes);
  app.use(`${prefix}/exams`, examRoutes);
  app.use(`${prefix}/hostel`, hostelRoutes);
  app.use(`${prefix}/nodues`, noDuesRoutes);
  app.use(`${prefix}/gatepass`, gatePassRoutes);
  app.use(`${prefix}/notifications`, notificationRoutes);
  app.use(`${prefix}/dashboard`, dashboardRoutes);
  app.use(`${prefix}/workflow`, workflowRoutes);
  app.use(`${prefix}/applications`, applicationRoutes);
  app.use(`${prefix}/library`, libraryRoutes);

  app.get(`${prefix}/health`, (req, res) => {
    res.json({ 
      success: true, 
      message: 'SmartCampus ERP API is running',
      timestamp: new Date().toISOString(),
      version: '1.0.0'
    });
  });
};

mountRoutes('/api');
mountRoutes('');

// =============================================
// ERROR HANDLING
// =============================================
app.use((err, req, res, next) => {
  console.error('❌ Server Error:', err.stack);
  res.status(err.status || 500).json({
    success: false,
    message: err.message || 'Internal Server Error',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack })
  });
});

app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route ${req.originalUrl} not found` });
});

// =============================================
if (!process.env.VERCEL) {
  app.listen(PORT, () => {
    console.log('\n🚀 SmartCampus ERP Server Started');
    console.log(`📡 API: http://localhost:${PORT}/api`);
    console.log(`🌍 Environment: ${process.env.NODE_ENV || 'development'}`);
    console.log('─'.repeat(50));
  });
}

module.exports = app;
