import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import http from 'http';

import authRouter from './routes/auth.js';
import invitesRouter from './routes/invites.js';
import orgRouter from './routes/org.js';
import fleetRouter, { handleTyreReadingIngest, requireDeviceKey } from './routes/fleet.js';
import publicRouter from './routes/public.js';
import devRouter from './routes/dev.js';
import { requireAuth } from './middleware/auth.js';
import { sweepExpiredSessions } from './auth/sessions.js';

const app = express();

const PORT = Number(process.env.PORT || 8787);
const APP_ORIGIN = process.env.APP_ORIGIN || process.env.CORS_ORIGIN || 'http://localhost:5173';
const isProd = process.env.NODE_ENV === 'production';

// ─── Security headers ────────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: false, // Frontend handles its own CSP via Vite
}));

// ─── CORS ────────────────────────────────────────────────────────────────────
app.use(cors({
  origin: APP_ORIGIN,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'X-Device-Key'],
}));

// ─── Body parsing and cookies ────────────────────────────────────────────────
app.use(express.json({ limit: '64kb' }));
app.use(cookieParser());

// ─── Rate limiters ───────────────────────────────────────────────────────────
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' },
  skipSuccessfulRequests: false,
});

const signupLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many signup attempts. Please try again in an hour.' },
});

const publicFormLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many submissions. Please try again later.' },
});

const deviceIngestLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Rate limit exceeded for device ingest.' },
});

// ─── CSRF check for state-changing requests ──────────────────────────────────
// With SameSite=Strict cookies and same-origin deployment, this is defence in depth.
app.use((req, res, next) => {
  if (['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method)) {
    const origin = req.headers['origin'];
    const referer = req.headers['referer'];
    const isDeviceIngest = req.path.startsWith('/api/ingest');
    if (!isDeviceIngest && origin && origin !== APP_ORIGIN) {
      res.status(403).json({ error: 'Cross-origin request not allowed.' });
      return;
    }
    if (!isDeviceIngest && !origin && referer) {
      try {
        const ref = new URL(referer);
        if (ref.origin !== APP_ORIGIN) {
          res.status(403).json({ error: 'Cross-origin request not allowed.' });
          return;
        }
      } catch {
        // malformed referer — allow (non-browser clients)
      }
    }
  }
  next();
});

// ─── Routes ──────────────────────────────────────────────────────────────────

// Public website routes (contact, demo-request, health) — rate limit first, then router
app.use('/api/contact', publicFormLimiter);
app.use('/api/demo-request', publicFormLimiter);
app.use('/api', publicRouter);

// Keep legacy stub routes for compatibility
app.get('/api/roles', (_req, res) => {
  res.json({
    hierarchy: ['owner', 'manager'],
    permissions: {
      owner: ['org:manage', 'role:assign:manager', 'fleet:write', 'fleet:read', 'alerts:ack', 'contacts:manage'],
      manager: ['fleet:write', 'fleet:read', 'alerts:ack'],
    },
  });
});

// Auth routes
app.use('/api/auth/signup-owner', signupLimiter);
app.use('/api/auth/resend-verification', authLimiter);
app.use('/api/auth/login', authLimiter);
app.use('/api/auth/login/verify-otp', authLimiter);
app.use('/api/auth/login/resend-otp', authLimiter);
app.use('/api/auth/forgot-password', authLimiter);
app.use('/api/auth/reset-password', authLimiter);
app.use('/api/invites/accept', authLimiter);
app.use('/api/auth', authRouter);

// Invitation routes
app.use('/api/invites', invitesRouter);

// Organisation routes
app.use('/api/org/:orgId', requireAuth, orgRouter);

// Fleet routes (nested under org)
app.use('/api/org/:orgId', requireAuth, fleetRouter);

// Device ingest (separate auth — no session cookie)
app.post('/api/ingest/tyre-reading', deviceIngestLimiter, requireDeviceKey as express.RequestHandler, handleTyreReadingIngest as express.RequestHandler);

// Development-only routes — not mounted in production
if (!isProd) {
  app.use('/api/dev', devRouter);
}

// ─── 404 and error handlers ──────────────────────────────────────────────────
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error('[unhandled]', err.message);
  res.status(500).json({ error: isProd ? 'Internal server error.' : err.message });
});

// ─── Start server ────────────────────────────────────────────────────────────
const server = http.createServer(app);

server.listen(PORT, () => {
  console.log(`\nManatec Mobility API — http://localhost:${PORT}`);
  console.log(`  NODE_ENV:   ${process.env.NODE_ENV || 'development'}`);
  console.log(`  DB_HOST:    ${process.env.DB_HOST || '(not set)'}`);
  console.log(`  DB_NAME:    ${process.env.DB_NAME || 'DB_FMS'}`);
  console.log(`  APP_ORIGIN: ${APP_ORIGIN}`);
  console.log(`  Email:      ${process.env.EMAIL_HOST ? process.env.EMAIL_HOST : 'stub (console logging)'}`);
  console.log('');
});

// Sweep expired sessions every 6 hours
setInterval(() => {
  sweepExpiredSessions()
    .then(n => { if (n > 0) console.log(`[sweep] Removed ${n} expired session(s).`); })
    .catch(err => console.error('[sweep error]', (err as Error).message));
}, 6 * 60 * 60 * 1000);

export default app;
