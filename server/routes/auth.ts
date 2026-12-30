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
    await sendVerificationEmail(email.toLowerCase().trim(), verifyRaw);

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
      message: 'Account created. Check your email to verify and activate your account.',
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

    if (user && !user.is_active && !user.email_verified_at) {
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

// ─── POST /api/auth/login ─────────────────────────────────────────────────────
router.post('/login', async (req: Request, res: Response) => {
  const parse = LoginSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Invalid request.' });
    return;
  }
  const { email, password, inviteToken } = parse.data;

  const INVALID = 'Invalid email or password, or account not yet verified.';

  let user: {
    id: string;
    password_hash: string;
    full_name: string;
    is_active: boolean;
    email_verified_at: string | null;
  } | null = null;
  try {
    user = await queryOne<{
      id: string;
      password_hash: string;
      full_name: string;
      is_active: boolean;
      email_verified_at: string | null;
    }>(
      `SELECT id, password_hash, full_name, is_active, email_verified_at
       FROM users WHERE email = $1`,
      [email.toLowerCase().trim()]
    );
  } catch (err) {
    console.error('[login] db lookup failed:', (err as Error).message);
    res.status(503).json({ error: 'Service temporarily unavailable. Please try again shortly.' });
    return;
  }

  if (!user || !user.is_active || !user.email_verified_at) {
    // Still run verify to prevent timing attacks
    if (user) await verifyPassword(user.password_hash, password);
    res.status(401).json({ error: INVALID });
    return;
  }
  const ok = await verifyPassword(user.password_hash, password);
  if (!ok) {
    res.status(401).json({ error: INVALID });
    return;
  }

  // Handle optional invite token: accept for existing users
  if (inviteToken) {
    const hash = hashToken(inviteToken.trim());
    try {
      await withTransaction(async (client) => {
        const invite = await client.query(
          `SELECT id, organisation_id, email
           FROM role_invites
           WHERE token_hash = $1
             AND used_at IS NULL
             AND revoked_at IS NULL
             AND expires_at > now()
           FOR UPDATE`,
          [hash]
        );
        if (!invite.rows[0]) return; // silently skip bad token at login
        const inv = invite.rows[0] as { id: string; organisation_id: string; email: string };
        if (inv.email && inv.email.toLowerCase() !== email.toLowerCase()) return;

        // Check if already a member
        const mem = await client.query(
          'SELECT id FROM memberships WHERE user_id = $1 AND organisation_id = $2',
          [user.id, inv.organisation_id]
        );
        if (!mem.rows[0]) {
          await client.query(
            `INSERT INTO memberships (user_id, organisation_id, role, full_name, phone)
             VALUES ($1, $2, 'manager', $3, NULL)`,
            [user.id, inv.organisation_id, user.full_name]
          );
        }
        await client.query(
          'UPDATE role_invites SET used_by = $1, used_at = now() WHERE id = $2',
          [user.id, inv.id]
        );
      });
    } catch (err) {
      console.error('[login invite]', (err as Error).message);
    }
  }

  // Load memberships
  let memberships: { rows: Array<{ organisation_id: string; org_name: string; role: string }> };
  try {
    memberships = await getPool().query<{
      organisation_id: string;
      org_name: string;
      role: string;
    }>(
      `SELECT m.organisation_id, o.name AS org_name, m.role
       FROM memberships m
       JOIN organisations o ON o.id = m.organisation_id
       WHERE m.user_id = $1 AND m.role IN ('owner','manager')`,
      [user.id]
    );
  } catch (err) {
    console.error('[login] memberships lookup failed:', (err as Error).message);
    res.status(503).json({ error: 'Service temporarily unavailable. Please try again shortly.' });
    return;
  }

  if (memberships.rows.length === 0) {
    res.status(403).json({ error: 'No authorised organisation access.' });
    return;
  }

  // Determine active org
  if (memberships.rows.length > 1) {
    res.json({
      requiresOrgSelection: true,
      memberships: memberships.rows.map(m => ({
        organisationId: m.organisation_id,
        organisationName: m.org_name,
        role: m.role,
      })),
    });
    return;
  }

  const activeMem = memberships.rows[0];
  try {
    const rawToken = await createSession(user.id, activeMem.organisation_id);
    await getPool().query('UPDATE users SET last_login_at = now() WHERE id = $1', [user.id]);

    res.cookie(SESSION_COOKIE, rawToken, cookieOpts(isProd));
    res.json({
      ok: true,
      role: activeMem.role,
      organisationId: activeMem.organisation_id,
      fullName: user.full_name,
    });
  } catch (err) {
    console.error('[login] session creation failed:', (err as Error).message);
    res.status(503).json({ error: 'Service temporarily unavailable. Please try again shortly.' });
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
router.get('/me', requireAuth, (req: Request, res: Response) => {
  const u = req.sessionUser!;
  res.json({
    id: u.userId,
    email: u.email,
    fullName: u.fullName,
    role: u.role,
    organisationId: u.organisationId,
    organisationName: u.organisationName,
  });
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
