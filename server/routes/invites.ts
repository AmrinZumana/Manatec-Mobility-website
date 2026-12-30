import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { withTransaction, queryOne } from '../db/pool.js';
import { generateTokenPair, hashToken } from '../auth/tokens.js';
import { hashPassword } from '../auth/password.js';
import { SESSION_COOKIE } from '../auth/sessions.js';
import { sendManagerInviteEmail } from '../email/mailer.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

const router = Router();

const isProd = process.env.NODE_ENV === 'production';

const SendSchema = z.object({
  organisationId: z.string().uuid(),
  email: z.string().email(),
  managerName: z.string().min(2).max(120).default('Manager'),
});

const AcceptSchema = z.object({
  token: z.string().min(10),
  email: z.string().email(),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
  phone: z.string().min(6).max(30).optional(),
});

// ─── GET /api/invites/verify ─────────────────────────────────────────────────
// READ-ONLY: validate token and return org/email info.
router.get('/verify', async (req: Request, res: Response) => {
  const raw = String(req.query['token'] ?? '').trim();
  if (!raw) {
    res.status(400).json({ valid: false, reason: 'missing_token' });
    return;
  }
  const hash = hashToken(raw);
  const row = await queryOne<{
    organisation_name: string;
    invite_email: string | null;
  }>(
    `SELECT o.name AS organisation_name, i.email AS invite_email
     FROM role_invites i
     JOIN organisations o ON o.id = i.organisation_id
     WHERE i.token_hash = $1
       AND i.used_at IS NULL
       AND i.revoked_at IS NULL
       AND i.expires_at > now()`,
    [hash]
  );
  if (!row) {
    res.status(404).json({ valid: false, reason: 'invalid_or_expired' });
    return;
  }
  res.json({
    valid: true,
    organisationName: row.organisation_name,
    inviteEmail: row.invite_email ?? null,
  });
});

// ─── POST /api/invites/send ───────────────────────────────────────────────────
router.post('/send', requireAuth, requireRole('owner'), async (req: Request, res: Response) => {
  const parse = SendSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() });
    return;
  }
  const { organisationId, email, managerName } = parse.data;
  const normalEmail = email.toLowerCase().trim();
  const user = req.sessionUser!;

  if (organisationId !== user.organisationId) {
    res.status(403).json({ error: 'Organisation access denied.' });
    return;
  }

  // Check for existing active invite
  const existing = await queryOne(
    `SELECT id FROM role_invites
     WHERE organisation_id = $1
       AND lower(email::TEXT) = $2
       AND used_at IS NULL
       AND revoked_at IS NULL
       AND expires_at > now()`,
    [organisationId, normalEmail]
  );
  if (existing) {
    res.status(409).json({ error: 'An active invitation already exists for this email. Use /resend to rotate it.' });
    return;
  }

  const { raw, hash } = generateTokenPair();
  let inviteId = '';

  try {
    const result = await withTransaction(async (client) => {
      const row = await client.query<{ id: string }>(
        `INSERT INTO role_invites (organisation_id, token_hash, role, email, created_by)
         VALUES ($1, $2, 'manager', $3, $4)
         RETURNING id`,
        [organisationId, hash, normalEmail, user.userId]
      );
      return row.rows[0].id;
    });
    inviteId = result;
  } catch (err) {
    console.error('[invites/send]', (err as Error).message);
    res.status(500).json({ error: 'Failed to create invitation.' });
    return;
  }

  // Send email (non-blocking for the token creation)
  let sent = false;
  let emailError = '';
  const org = await queryOne<{ name: string }>(
    'SELECT name FROM organisations WHERE id = $1', [organisationId]
  );
  try {
    await sendManagerInviteEmail(normalEmail, managerName, org?.name ?? '', raw);
    sent = true;
  } catch (err) {
    emailError = (err as Error).message;
    console.error('[invites/send] email failed:', emailError);
  }

  res.status(201).json({
    created: true,
    sent,
    inviteId,
    ...(sent ? {} : { emailError: 'Email delivery failed. Use /resend to retry.' }),
  });
});

// ─── POST /api/invites/resend ─────────────────────────────────────────────────
router.post('/resend', requireAuth, requireRole('owner'), async (req: Request, res: Response) => {
  const parse = SendSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.' });
    return;
  }
  const { organisationId, email, managerName } = parse.data;
  const normalEmail = email.toLowerCase().trim();
  const user = req.sessionUser!;

  if (organisationId !== user.organisationId) {
    res.status(403).json({ error: 'Organisation access denied.' });
    return;
  }

  const { raw, hash } = generateTokenPair();
  let inviteId = '';

  try {
    const result = await withTransaction(async (client) => {
      // Atomically revoke existing active invites and insert new one
      await client.query(
        `UPDATE role_invites SET revoked_at = now()
         WHERE organisation_id = $1
           AND lower(email::TEXT) = $2
           AND used_at IS NULL
           AND revoked_at IS NULL`,
        [organisationId, normalEmail]
      );
      const row = await client.query<{ id: string }>(
        `INSERT INTO role_invites (organisation_id, token_hash, role, email, created_by)
         VALUES ($1, $2, 'manager', $3, $4)
         RETURNING id`,
        [organisationId, hash, normalEmail, user.userId]
      );
      return row.rows[0].id;
    });
    inviteId = result;
  } catch (err) {
    console.error('[invites/resend]', (err as Error).message);
    res.status(500).json({ error: 'Failed to rotate invitation.' });
    return;
  }

  let sent = false;
  const org = await queryOne<{ name: string }>(
    'SELECT name FROM organisations WHERE id = $1', [organisationId]
  );
  try {
    await sendManagerInviteEmail(normalEmail, managerName, org?.name ?? '', raw);
    sent = true;
  } catch (err) {
    console.error('[invites/resend] email failed:', (err as Error).message);
  }

  res.status(201).json({
    created: true,
    sent,
    inviteId,
    ...(sent ? {} : { emailError: 'Email delivery failed. The old invite is revoked. Retry /resend.' }),
  });
});

// ─── POST /api/invites/accept ─────────────────────────────────────────────────
router.post('/accept', async (req: Request, res: Response) => {
  const parse = AcceptSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() });
    return;
  }
  const { token, email, password, fullName, phone } = parse.data;
  const normalEmail = email.toLowerCase().trim();
  const hash = hashToken(token.trim());

  try {
    const { orgId, rawSession } = await withTransaction(async (client) => {
      // Lock and validate invite
      const invRow = await client.query(
        `SELECT id, organisation_id, email, created_by
         FROM role_invites
         WHERE token_hash = $1
           AND used_at IS NULL
           AND revoked_at IS NULL
           AND expires_at > now()
         FOR UPDATE`,
        [hash]
      );
      if (!invRow.rows[0]) {
        throw Object.assign(new Error('invalid_invite'), { code: 404 });
      }
      const inv = invRow.rows[0] as {
        id: string;
        organisation_id: string;
        email: string | null;
        created_by: string;
      };

      // Validate email matches invite
      if (inv.email && inv.email.toLowerCase() !== normalEmail) {
        throw Object.assign(new Error('email_mismatch'), { code: 403 });
      }

      // Confirm owner/org is active
      const orgCheck = await client.query(
        `SELECT o.id FROM organisations o
         JOIN memberships m ON m.organisation_id = o.id AND m.role = 'owner'
         JOIN users u ON u.id = m.user_id AND u.is_active = TRUE
         WHERE o.id = $1`,
        [inv.organisation_id]
      );
      if (!orgCheck.rows[0]) {
        throw Object.assign(new Error('org_inactive'), { code: 403 });
      }

      // Check for existing account with this email
      const existing = await client.query<{ id: string }>(
        'SELECT id FROM users WHERE email = $1',
        [normalEmail]
      );
      if (existing.rows[0]) {
        throw Object.assign(new Error('account_exists'), { code: 409 });
      }

      const passwordHash = await hashPassword(password);

      // Create user (email is verified — invite proves ownership)
      const userRow = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, full_name, phone,
                            is_active, email_verified_at)
         VALUES ($1, $2, $3, $4, TRUE, now())
         RETURNING id`,
        [normalEmail, passwordHash, fullName.trim(), phone?.trim() || null]
      );
      const userId = userRow.rows[0].id;

      // Create membership
      await client.query(
        `INSERT INTO memberships
           (user_id, organisation_id, role, full_name, phone, invited_by)
         VALUES ($1, $2, 'manager', $3, $4, $5)`,
        [userId, inv.organisation_id, fullName.trim(), phone?.trim() || null, inv.created_by]
      );

      // Mark invite used
      await client.query(
        'UPDATE role_invites SET used_by = $1, used_at = now() WHERE id = $2',
        [userId, inv.id]
      );

      // Create session in the same transaction context
      const { raw: sessionRaw, hash: sessionHash } = generateTokenPair();
      const expiresAt = new Date(Date.now() + Number(process.env.SESSION_TTL_DAYS || 30) * 86400_000);
      await client.query(
        `INSERT INTO sessions (user_id, token_hash, active_org_id, expires_at)
         VALUES ($1, $2, $3, $4)`,
        [userId, sessionHash, inv.organisation_id, expiresAt]
      );

      return { orgId: inv.organisation_id, rawSession: sessionRaw };
    });

    res.cookie(SESSION_COOKIE, rawSession, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'strict' : 'lax',
      path: '/',
      maxAge: Number(process.env.SESSION_TTL_DAYS || 30) * 86400 * 1000,
    });

    res.json({ ok: true, role: 'manager', organisationId: orgId });
  } catch (err) {
    const e = err as { code?: number; message: string };
    if (e.code === 404) {
      res.status(404).json({ error: 'Invalid or expired invitation link.' });
    } else if (e.code === 403) {
      res.status(403).json({ error: e.message === 'email_mismatch'
        ? 'This invitation was issued for a different email address.'
        : 'The organisation is not yet active.' });
    } else if (e.code === 409) {
      res.status(409).json({
        error: 'An account with this email already exists. Please log in and accept the invitation from your account.',
      });
    } else {
      console.error('[invites/accept]', e.message);
      res.status(500).json({ error: 'Failed to accept invitation.' });
    }
  }
});

export default router;
