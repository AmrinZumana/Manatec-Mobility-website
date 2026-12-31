import crypto from 'crypto';
import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getPool, withTransaction, queryOne } from '../db/pool.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { generateTokenPair, hashToken } from '../auth/tokens.js';
import {
  SESSION_COOKIE,
  createSession,
  destroySession,
  destroyAllSessions,
} from '../auth/sessions.js';
import {
  sendLoginOtpEmail,
  sendVerificationEmail,
  sendPasswordResetEmail,
} from '../email/mailer.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// ─── Schema validators ───────────────────────────────────────────────────────

const ManagerContactSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(6).max(30),
  email: z.string().email(),
  notify: z.boolean().default(true),
});

const SignupOwnerSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
  phone: z.string().min(6).max(30).optional(),
  orgName: z.string().min(2).max(200),
  managerContacts: z.array(ManagerContactSchema).max(20).default([]),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  inviteToken: z.string().optional(),
});

const ForgotSchema = z.object({ email: z.string().email() });

const ResetSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8).max(128),
});

const SelectOrgSchema = z.object({ organisationId: z.string().uuid() });

const VerifyOtpSchema = z.object({
  challenge: z.string().min(20),
  otp: z.string().regex(/^\d{6}$/, 'OTP must be a 6-digit code.'),
  inviteToken: z.string().optional(),
});

const ResendOtpSchema = z.object({
  challenge: z.string().min(20),
});

const UpdateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().min(6).max(30).optional().nullable(),
});

const OTP_EXPIRY_MINUTES = 5;
const OTP_RESEND_COOLDOWN_SECONDS = 30;
const OTP_MAX_RESENDS = 5;

function generateOtp(): string {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

function hashOtp(challenge: string, otp: string): string {
  return hashToken(`${challenge}:${otp}`);
}

function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const shown = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${shown}***@${domain}`;
}

function safeHashEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function cookieOpts(prod: boolean) {
  return {
    httpOnly: true,
    secure: prod,
    sameSite: (prod ? 'strict' : 'lax') as 'strict' | 'lax',
    path: '/',
    maxAge: Number(process.env.SESSION_TTL_DAYS || 30) * 86400 * 1000,
  };
}

const isProd = process.env.NODE_ENV === 'production';

function slugify(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// ─── POST /api/auth/signup-owner ─────────────────────────────────────────────
router.post('/signup-owner', async (req: Request, res: Response) => {
  const parse = SignupOwnerSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() });
    return;
  }
  const { email, password, fullName, phone, orgName, managerContacts } = parse.data;

  // Check duplicate email
  const existing = await queryOne(
    'SELECT id FROM users WHERE email = $1',
    [email.toLowerCase().trim()]
  );
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const passwordHash = await hashPassword(password);
  const rawVerifyToken = '';
  let verifyRaw = '';

  try {
    const result = await withTransaction(async (client) => {
      // Create user (not yet active — requires email verification)
      const userRow = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name, phone, is_active, email_verified_at)
         VALUES ($1, $2, $3, $4, FALSE, NULL)
         RETURNING id`,
        [email.toLowerCase().trim(), passwordHash, fullName.trim(), phone?.trim() || null]
      );
      const userId = userRow.rows[0].id;

      // Create organisation
      const baseSlug = slugify(orgName);
      const suffix = Math.random().toString(36).slice(2, 8);
      const slug = `${baseSlug}-${suffix}`;
      const orgRow = await client.query<{ id: string }>(
        `INSERT INTO organisations (name, slug, created_by) VALUES ($1, $2, $3) RETURNING id`,
        [orgName.trim(), slug, userId]
      );
      const orgId = orgRow.rows[0].id;

      // Create owner membership
      await client.query(
        `INSERT INTO memberships (user_id, organisation_id, role, full_name, phone)
         VALUES ($1, $2, 'owner', $3, $4)`,
        [userId, orgId, fullName.trim(), phone?.trim() || null]
      );

      // Save manager contacts
      for (const c of managerContacts) {
        await client.query(
          `INSERT INTO manager_contacts
             (organisation_id, owner_user_id, name, phone, email, send_notification)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (organisation_id, email) DO NOTHING`,
          [orgId, userId, c.name.trim(), c.phone.trim(), c.email.toLowerCase().trim(), c.notify]
        );
      }

      // Email verification token
      const { raw, hash } = generateTokenPair();
      await client.query(
        `INSERT INTO email_verification_tokens (user_id, token_hash)
         VALUES ($1, $2)`,
        [userId, hash]
      );

      return { userId, orgId, verifyRaw: raw };
    });

    verifyRaw = result.verifyRaw;

    // Send verification email (after transaction commits)
    let emailSent = true;
    try {
      await sendVerificationEmail(email.toLowerCase().trim(), verifyRaw);
    } catch (mailErr) {
      emailSent = false;
      console.error('[signup-owner] verification email failed:', (mailErr as Error).message);
    }

    // Queue invite emails for notify=true contacts (best effort, non-blocking)
    if (managerContacts.some(c => c.notify)) {
      void (async () => {
        for (const c of managerContacts.filter(m => m.notify)) {
          try {
            const inviteResult = await withTransaction(async (client) => {
              const { raw, hash } = generateTokenPair();
              const invRow = await client.query<{ id: string }>(
                `INSERT INTO role_invites
                   (organisation_id, token_hash, role, email, created_by)
                 VALUES ($1, $2, 'manager', $3, $4)
                 RETURNING id`,
                [result.orgId, hash, c.email.toLowerCase().trim(), result.userId]
              );
              return { raw, inviteId: invRow.rows[0].id };
            });
            const org = await queryOne<{ name: string }>(
              'SELECT name FROM organisations WHERE id = $1', [result.orgId]
            );
            const { sendManagerInviteEmail } = await import('../email/mailer.js');
            await sendManagerInviteEmail(
              c.email.toLowerCase().trim(),
              c.name,
              org?.name ?? orgName,
              inviteResult.raw
            );
          } catch (err) {
            console.error('[signup] Failed to send invite to', c.email, (err as Error).message);
          }
        }
      })();
    }

    res.status(201).json({
      ok: true,
      emailSent,
      message: emailSent
        ? 'Account created. Check your email to verify and activate your account.'
        : 'Account created, but we could not send the verification email right now. Please try resending verification once email delivery is configured.',
    });
  } catch (err) {
    console.error('[signup-owner]', (err as Error).message);
    res.status(500).json({ error: 'Registration failed. Please try again.' });
  }
  void rawVerifyToken;
});

// ─── POST /api/auth/resend-verification ─────────────────────────────────────
// Always returns 200 with a generic message to prevent email enumeration.
router.post('/resend-verification', async (req: Request, res: Response) => {
  const GENERIC = 'If an unverified account exists for this email, a new verification link has been sent.';
  const parse = ForgotSchema.safeParse(req.body);
  if (!parse.success) {
    res.json({ ok: true, message: GENERIC });
    return;
  }
  const normalizedEmail = parse.data.email.toLowerCase().trim();

  try {
    const user = await queryOne<{
      id: string;
      is_active: boolean;
      email_verified_at: string | null;
    }>(
      'SELECT id, is_active, email_verified_at FROM users WHERE email = $1',
      [normalizedEmail]
    );

    if (user && !user.email_verified_at) {
      const rawToken = await withTransaction(async (client) => {
        // Atomically invalidate previous unused verification tokens for this user
        await client.query(
          `UPDATE email_verification_tokens SET used_at = now()
           WHERE user_id = $1 AND used_at IS NULL`,
          [user.id]
        );
        const { raw, hash } = generateTokenPair();
        await client.query(
          `INSERT INTO email_verification_tokens (user_id, token_hash)
           VALUES ($1, $2)`,
          [user.id, hash]
        );
        return raw;
      });

      await sendVerificationEmail(normalizedEmail, rawToken);
    }
  } catch (err) {
    console.error('[resend-verification]', (err as Error).message);
  }

  res.json({ ok: true, message: GENERIC });
});

// ─── GET /api/auth/verify-email ──────────────────────────────────────────────
// READ-ONLY: validate the token and return metadata. No state change.
router.get('/verify-email', async (req: Request, res: Response) => {
  const raw = String(req.query['token'] ?? '').trim();
  if (!raw) {
    res.status(400).json({ valid: false, reason: 'missing_token' });
    return;
  }
  const hash = hashToken(raw);
  const row = await queryOne<{ email: string; user_id: string }>(
    `SELECT u.email, t.id AS token_id, t.user_id
     FROM email_verification_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1
       AND t.used_at IS NULL
       AND t.expires_at > now()`,
    [hash]
  );
  if (!row) {
    res.status(404).json({ valid: false, reason: 'invalid_or_expired' });
    return;
  }
  res.json({ valid: true, email: row.email });
});

// ─── POST /api/auth/verify-email ─────────────────────────────────────────────
// STATE-CHANGING: activates the account.
router.post('/verify-email', async (req: Request, res: Response) => {
  const raw = String((req.body as { token?: string }).token ?? '').trim();
  if (!raw) {
    res.status(400).json({ error: 'Token required.' });
    return;
  }
  const hash = hashToken(raw);

  try {
    await withTransaction(async (client) => {
      const row = await client.query<{ user_id: string; token_id: string }>(
        `SELECT t.id AS token_id, t.user_id
         FROM email_verification_tokens t
         WHERE t.token_hash = $1
           AND t.used_at IS NULL
           AND t.expires_at > now()
         FOR UPDATE`,
        [hash]
      );
      if (!row.rows[0]) throw Object.assign(new Error('invalid'), { code: 404 });

      await client.query(
        `UPDATE users
         SET email_verified_at = now(), is_active = TRUE
         WHERE id = $1`,
        [row.rows[0].user_id]
      );
      await client.query(
        `UPDATE email_verification_tokens SET used_at = now() WHERE id = $1`,
        [row.rows[0].token_id]
      );
    });
    res.json({ verified: true });
  } catch (err) {
    const e = err as { code?: number; message: string };
    if (e.code === 404) {
      res.status(404).json({ error: 'Invalid or expired verification link.' });
      return;
    }
    console.error('[verify-email]', e.message);
    res.status(500).json({ error: 'Verification failed.' });
  }
});

// ─── POST /api/auth/login (Step 1: Verify password & send Email OTP) ─────────
router.post('/login', async (req: Request, res: Response) => {
  const parse = LoginSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Invalid request.' });
    return;
  }
  const { email, password } = parse.data;
  const normalEmail = email.toLowerCase().trim();

  const INVALID = 'Invalid email or password, or account not yet verified.';

  let user: {
    id: string;
    email: string;
    password_hash: string;
    full_name: string;
    is_active: boolean;
    email_verified_at: string | null;
  } | null = null;
  try {
    user = await queryOne<{
      id: string;
      email: string;
      password_hash: string;
      full_name: string;
      is_active: boolean;
      email_verified_at: string | null;
    }>(
      `SELECT id, email::TEXT AS email, password_hash, full_name, is_active, email_verified_at
       FROM users WHERE email = $1`,
      [normalEmail]
    );
  } catch (err) {
    console.error('[login] db lookup failed:', (err as Error).message);
    res.status(503).json({ error: 'Service temporarily unavailable. Please try again shortly.' });
    return;
  }

  if (!user || !user.is_active || !user.email_verified_at) {
    if (user) await verifyPassword(user.password_hash, password);
    res.status(401).json({ error: INVALID });
    return;
  }
  const ok = await verifyPassword(user.password_hash, password);
  if (!ok) {
    res.status(401).json({ error: INVALID });
    return;
  }

  // Confirm user has an Owner or Manager membership before issuing OTP
  let membershipCheck: { cnt: string } | null = null;
  try {
    membershipCheck = await queryOne<{ cnt: string }>(
      `SELECT COUNT(*)::TEXT AS cnt FROM memberships
       WHERE user_id = $1 AND role IN ('owner','manager')`,
      [user.id]
    );
  } catch (err) {
    console.error('[login] membership check failed:', (err as Error).message);
    res.status(503).json({ error: 'Service temporarily unavailable. Please try again shortly.' });
    return;
  }
  if (!Number(membershipCheck?.cnt ?? 0)) {
    res.status(403).json({ error: 'No authorised organisation access.' });
    return;
  }

  // Generate opaque challenge token + 6-digit CSPRNG OTP (store ONLY SHA-256 hashes)
  const { raw: challenge, hash: challengeHash } = generateTokenPair(32);
  const otp = generateOtp();
  const otpHash = hashOtp(challenge, otp);

  try {
    await withTransaction(async (client) => {
      // Invalidate previous unused OTPs for this user
      await client.query(
        `UPDATE login_otp_tokens SET used_at = now()
         WHERE user_id = $1 AND used_at IS NULL`,
        [user!.id]
      );
      await client.query(
        `INSERT INTO login_otp_tokens
           (user_id, challenge_hash, otp_hash, attempts, max_attempts, resend_count, last_sent_at, expires_at)
         VALUES ($1, $2, $3, 0, 5, 0, now(), now() + make_interval(mins => $4))`,
        [user!.id, challengeHash, otpHash, OTP_EXPIRY_MINUTES]
      );
    });
  } catch (err) {
    console.error('[login] OTP creation failed:', (err as Error).message);
    res.status(503).json({ error: 'Unable to initiate OTP verification. Please ensure migrations are applied.' });
    return;
  }

  let emailSent = true;
  try {
    await sendLoginOtpEmail(user.email, otp);
  } catch (err) {
    emailSent = false;
    console.error('[login] OTP email failed:', (err as Error).message);
  }

  // NEVER create a session or return the OTP before Step 2 verification succeeds
  res.json({
    ok: true,
    otpRequired: true,
    challenge,
    emailMasked: maskEmail(user.email),
    expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
    resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
    emailSent,
    ...(emailSent
      ? {}
      : { message: 'We could not deliver the verification code right now. Please retry sending the code.' }),
  });
});

// ─── POST /api/auth/login/verify-otp (Step 2: Validate OTP & create session) ─
router.post('/login/verify-otp', async (req: Request, res: Response) => {
  const parse = VerifyOtpSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Please enter a valid 6-digit verification code.' });
    return;
  }
  const { challenge, otp, inviteToken } = parse.data;
  const challengeHash = hashToken(challenge);
  const candidateOtpHash = hashOtp(challenge, otp);

  try {
    const outcome = await withTransaction(async (client) => {
      const row = await client.query<{
        id: string;
        user_id: string;
        otp_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: string;
        used_at: string | null;
        email: string;
        full_name: string;
        is_active: boolean;
        email_verified_at: string | null;
      }>(
        `SELECT t.id, t.user_id, t.otp_hash, t.attempts, t.max_attempts, t.expires_at, t.used_at,
                u.email::TEXT AS email, u.full_name, u.is_active, u.email_verified_at
         FROM login_otp_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.challenge_hash = $1
         FOR UPDATE OF t`,
        [challengeHash]
      );

      const rec = row.rows[0];
      if (!rec || rec.used_at || !rec.is_active || !rec.email_verified_at) {
        return { kind: 'invalid' as const };
      }
      if (new Date(rec.expires_at).getTime() <= Date.now()) {
        await client.query('UPDATE login_otp_tokens SET used_at = now() WHERE id = $1', [rec.id]);
        return { kind: 'expired' as const };
      }
      if (rec.attempts >= rec.max_attempts) {
        await client.query('UPDATE login_otp_tokens SET used_at = now() WHERE id = $1', [rec.id]);
        return { kind: 'locked' as const };
      }

      if (!safeHashEqual(rec.otp_hash, candidateOtpHash)) {
        const nextAttempts = rec.attempts + 1;
        await client.query(
          `UPDATE login_otp_tokens
           SET attempts = $1, used_at = CASE WHEN $1 >= max_attempts THEN now() ELSE used_at END
           WHERE id = $2`,
          [nextAttempts, rec.id]
        );
        return {
          kind: nextAttempts >= rec.max_attempts ? ('locked' as const) : ('wrong' as const),
          attemptsRemaining: Math.max(0, rec.max_attempts - nextAttempts),
        };
      }

      // OTP valid — mark used (single-use)
      await client.query('UPDATE login_otp_tokens SET used_at = now() WHERE id = $1', [rec.id]);

      // Optional invite token redemption
      if (inviteToken) {
        const invHash = hashToken(inviteToken.trim());
        const inv = await client.query<{ id: string; organisation_id: string; email: string | null }>(
          `SELECT id, organisation_id, email::TEXT AS email
           FROM role_invites
           WHERE token_hash = $1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at > now()
           FOR UPDATE`,
          [invHash]
        );
        const foundInv = inv.rows[0];
        if (foundInv && (!foundInv.email || foundInv.email.toLowerCase() === rec.email.toLowerCase())) {
          const existingMem = await client.query(
            'SELECT id FROM memberships WHERE user_id = $1 AND organisation_id = $2',
            [rec.user_id, foundInv.organisation_id]
          );
          if (!existingMem.rows[0]) {
            await client.query(
              `INSERT INTO memberships (user_id, organisation_id, role, full_name, phone)
               VALUES ($1, $2, 'manager', $3, NULL)`,
              [rec.user_id, foundInv.organisation_id, rec.full_name]
            );
          }
          await client.query(
            'UPDATE role_invites SET used_by = $1, used_at = now() WHERE id = $2',
            [rec.user_id, foundInv.id]
          );
        }
      }

      const mems = await client.query<{ organisation_id: string; org_name: string; role: string }>(
        `SELECT m.organisation_id, o.name AS org_name, m.role
         FROM memberships m
         JOIN organisations o ON o.id = m.organisation_id
         WHERE m.user_id = $1 AND m.role IN ('owner','manager')`,
        [rec.user_id]
      );

      if (!mems.rows.length) {
        return { kind: 'no_org' as const };
      }

      const activeMem = mems.rows[0];
      const rawSession = await createSession(rec.user_id, activeMem.organisation_id, client);
      await client.query('UPDATE users SET last_login_at = now() WHERE id = $1', [rec.user_id]);

      return {
        kind: 'ok' as const,
        rawSession,
        role: activeMem.role,
        organisationId: activeMem.organisation_id,
        organisationName: activeMem.org_name,
        fullName: rec.full_name,
      };
    });

    if (outcome.kind === 'invalid') {
      res.status(401).json({ error: 'Invalid or already-used verification code. Please sign in again.' });
      return;
    }
    if (outcome.kind === 'expired') {
      res.status(401).json({ error: 'Verification code expired. Please sign in again or request a new code.' });
      return;
    }
    if (outcome.kind === 'locked') {
      res.status(429).json({ error: 'Too many invalid attempts. Please sign in again to request a new code.' });
      return;
    }
    if (outcome.kind === 'wrong') {
      res.status(401).json({
        error: `Incorrect verification code. ${outcome.attemptsRemaining} attempt(s) remaining.`,
      });
      return;
    }
    if (outcome.kind === 'no_org') {
      res.status(403).json({ error: 'No authorised organisation access.' });
      return;
    }

    res.cookie(SESSION_COOKIE, outcome.rawSession, cookieOpts(isProd));
    res.json({
      ok: true,
      role: outcome.role,
      organisationId: outcome.organisationId,
      organisationName: outcome.organisationName,
      fullName: outcome.fullName,
    });
  } catch (err) {
    console.error('[login/verify-otp]', (err as Error).message);
    res.status(500).json({ error: 'OTP verification failed. Please try again.' });
  }
});

// ─── POST /api/auth/login/resend-otp ─────────────────────────────────────────
router.post('/login/resend-otp', async (req: Request, res: Response) => {
  const parse = ResendOtpSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Invalid verification session.' });
    return;
  }
  const { challenge } = parse.data;
  const challengeHash = hashToken(challenge);
  const newOtp = generateOtp();
  const newOtpHash = hashOtp(challenge, newOtp);

  try {
    const result = await withTransaction(async (client) => {
      const row = await client.query<{
        id: string;
        email: string;
        resend_count: number;
        last_sent_at: string;
        used_at: string | null;
        is_active: boolean;
      }>(
        `SELECT t.id, u.email::TEXT AS email, t.resend_count, t.last_sent_at, t.used_at, u.is_active
         FROM login_otp_tokens t
         JOIN users u ON u.id = t.user_id
         WHERE t.challenge_hash = $1
         FOR UPDATE OF t`,
        [challengeHash]
      );

      const rec = row.rows[0];
      if (!rec || rec.used_at || !rec.is_active) {
        return { kind: 'invalid' as const };
      }
      if (rec.resend_count >= OTP_MAX_RESENDS) {
        return { kind: 'maxed' as const };
      }
      const elapsedSec = (Date.now() - new Date(rec.last_sent_at).getTime()) / 1000;
      if (elapsedSec < OTP_RESEND_COOLDOWN_SECONDS) {
        return {
          kind: 'cooldown' as const,
          retryAfter: Math.ceil(OTP_RESEND_COOLDOWN_SECONDS - elapsedSec),
        };
      }

      await client.query(
        `UPDATE login_otp_tokens
         SET otp_hash = $1,
             attempts = 0,
             resend_count = resend_count + 1,
             last_sent_at = now(),
             expires_at = now() + make_interval(mins => $2)
         WHERE id = $3`,
        [newOtpHash, OTP_EXPIRY_MINUTES, rec.id]
      );
      return { kind: 'ok' as const, email: rec.email };
    });

    if (result.kind === 'invalid') {
      res.status(401).json({ error: 'Verification session expired. Please sign in again.' });
      return;
    }
    if (result.kind === 'maxed') {
      res.status(429).json({ error: 'Maximum resend limit reached. Please sign in again.' });
      return;
    }
    if (result.kind === 'cooldown') {
      res.status(429).json({
        error: `Please wait ${result.retryAfter}s before requesting a new code.`,
        retryAfter: result.retryAfter,
      });
      return;
    }

    let emailSent = true;
    try {
      await sendLoginOtpEmail(result.email, newOtp);
    } catch (err) {
      emailSent = false;
      console.error('[login/resend-otp] email failed:', (err as Error).message);
    }

    res.json({
      ok: true,
      emailSent,
      expiresInSeconds: OTP_EXPIRY_MINUTES * 60,
      resendCooldownSeconds: OTP_RESEND_COOLDOWN_SECONDS,
      ...(emailSent ? {} : { message: 'Code regenerated, but email delivery failed. Please retry.' }),
    });
  } catch (err) {
    console.error('[login/resend-otp]', (err as Error).message);
    res.status(500).json({ error: 'Could not resend verification code.' });
  }
});

// ─── POST /api/auth/select-org ───────────────────────────────────────────────
router.post('/select-org', requireAuth, async (req: Request, res: Response) => {
  const parse = SelectOrgSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Valid organisationId required.' });
    return;
  }
  const { organisationId } = parse.data;
  const user = req.sessionUser!;

  // Confirm membership exists
  const mem = await queryOne<{ role: string; full_name: string }>(
    `SELECT m.role, m.full_name
     FROM memberships m
     WHERE m.user_id = $1 AND m.organisation_id = $2 AND m.role IN ('owner','manager')`,
    [user.userId, organisationId]
  );
  if (!mem) {
    res.status(403).json({ error: 'Not a member of that organisation.' });
    return;
  }

  // Destroy old session and create a new one for the selected org
  await destroySession(req.sessionToken!);
  const rawToken = await createSession(user.userId, organisationId);

  const org = await queryOne<{ name: string }>(
    'SELECT name FROM organisations WHERE id = $1', [organisationId]
  );

  res.cookie(SESSION_COOKIE, rawToken, cookieOpts(isProd));
  res.json({
    ok: true,
    role: mem.role,
    organisationId,
    organisationName: org?.name,
    fullName: mem.full_name,
  });
});

// ─── POST /api/auth/logout ───────────────────────────────────────────────────
router.post('/logout', async (req: Request, res: Response) => {
  const raw = req.cookies?.[SESSION_COOKIE];
  if (raw) await destroySession(raw);
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.json({ loggedOut: true });
});

// ─── GET /api/auth/me ────────────────────────────────────────────────────────
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  const u = req.sessionUser!;
  const row = await queryOne<{ phone: string | null; last_login_at: string | null; created_at: string }>(
    'SELECT phone, last_login_at, created_at FROM users WHERE id = $1',
    [u.userId]
  );
  res.json({
    id: u.userId,
    email: u.email,
    fullName: u.fullName,
    phone: row?.phone ?? null,
    lastLoginAt: row?.last_login_at ?? null,
    createdAt: row?.created_at ?? null,
    role: u.role,
    organisationId: u.organisationId,
    organisationName: u.organisationName,
  });
});

// ─── PATCH /api/auth/me ──────────────────────────────────────────────────────
router.patch('/me', requireAuth, async (req: Request, res: Response) => {
  const parse = UpdateProfileSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() });
    return;
  }
  const u = req.sessionUser!;
  const fields: string[] = [];
  const vals: unknown[] = [];
  let i = 1;
  if (parse.data.fullName !== undefined) {
    fields.push(`full_name = $${i++}`);
    vals.push(parse.data.fullName.trim());
  }
  if (parse.data.phone !== undefined) {
    fields.push(`phone = $${i++}`);
    vals.push(parse.data.phone?.trim() || null);
  }
  if (!fields.length) {
    res.json({ updated: false });
    return;
  }
  vals.push(u.userId);
  await getPool().query(`UPDATE users SET ${fields.join(', ')} WHERE id = $${i}`, vals);
  if (parse.data.fullName !== undefined) {
    await getPool().query(
      'UPDATE memberships SET full_name = $1 WHERE user_id = $2 AND organisation_id = $3',
      [parse.data.fullName.trim(), u.userId, u.organisationId]
    );
  }
  res.json({ updated: true });
});

// ─── POST /api/auth/forgot-password ─────────────────────────────────────────
router.post('/forgot-password', async (req: Request, res: Response) => {
  const parse = ForgotSchema.safeParse(req.body);
  // Always return 200 to prevent email enumeration
  if (!parse.success) {
    res.json({ ok: true, message: 'If this email is registered, a reset link has been sent.' });
    return;
  }
  const { email } = parse.data;

  try {
    const user = await queryOne<{ id: string; is_active: boolean }>(
      'SELECT id, is_active FROM users WHERE email = $1',
      [email.toLowerCase().trim()]
    );
    if (user && user.is_active) {
      await withTransaction(async (client) => {
        // Invalidate existing unused reset tokens
        await client.query(
          `UPDATE password_reset_tokens SET used_at = now()
           WHERE user_id = $1 AND used_at IS NULL`,
          [user.id]
        );
        const { raw, hash } = generateTokenPair();
        await client.query(
          'INSERT INTO password_reset_tokens (user_id, token_hash) VALUES ($1, $2)',
          [user.id, hash]
        );
        return raw;
      }).then(async (raw) => {
        await sendPasswordResetEmail(email.toLowerCase().trim(), raw as string);
      });
    }
  } catch (err) {
    console.error('[forgot-password]', (err as Error).message);
  }

  res.json({ ok: true, message: 'If this email is registered, a reset link has been sent.' });
});

// ─── POST /api/auth/reset-password ──────────────────────────────────────────
router.post('/reset-password', async (req: Request, res: Response) => {
  const parse = ResetSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Token and newPassword (min 8 chars) required.' });
    return;
  }
  const { token, newPassword } = parse.data;
  const hash = hashToken(token.trim());

  try {
    await withTransaction(async (client) => {
      const row = await client.query<{ id: string; user_id: string }>(
        `SELECT id, user_id FROM password_reset_tokens
         WHERE token_hash = $1
           AND used_at IS NULL
           AND expires_at > now()
         FOR UPDATE`,
        [hash]
      );
      if (!row.rows[0]) throw Object.assign(new Error('invalid'), { code: 404 });

      const { id: tokenId, user_id: userId } = row.rows[0];
      const passwordHash = await hashPassword(newPassword);

      await client.query(
        'UPDATE users SET password_hash = $1 WHERE id = $2',
        [passwordHash, userId]
      );
      await client.query(
        'UPDATE password_reset_tokens SET used_at = now() WHERE id = $1',
        [tokenId]
      );
      // Invalidate all existing sessions
      await destroyAllSessions(userId, client);
    });

    res.json({ reset: true });
  } catch (err) {
    const e = err as { code?: number; message: string };
    if (e.code === 404) {
      res.status(400).json({ error: 'Invalid or expired reset link.' });
      return;
    }
    console.error('[reset-password]', e.message);
    res.status(500).json({ error: 'Password reset failed.' });
  }
});

export default router;
