import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getPool, queryOne, query } from '../db/pool.js';
import { requireAuth, requireRole, requireOrgAccess } from '../middleware/auth.js';

const router = Router({ mergeParams: true });

const ContactSchema = z.object({
  name: z.string().min(2).max(120),
  phone: z.string().min(6).max(30),
  email: z.string().email(),
  sendNotification: z.boolean().default(true),
});

// ─── GET /api/org/:orgId ──────────────────────────────────────────────────────
router.get('/', requireAuth, requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const org = await queryOne<{ id: string; name: string; slug: string; created_at: string }>(
    'SELECT id, name, slug, created_at FROM organisations WHERE id = $1',
    [orgId]
  );
  const counts = await queryOne<{ members: string }>(
    'SELECT COUNT(*) AS members FROM memberships WHERE organisation_id = $1',
    [orgId]
  );
  res.json({ ...org, memberCount: Number(counts?.members ?? 0) });
});

// ─── GET /api/org/:orgId/members ─────────────────────────────────────────────
router.get('/members', requireAuth, requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const rows = await query(
    `SELECT m.id, m.user_id, m.role, m.full_name, m.phone, m.created_at,
            u.email, u.last_login_at
     FROM memberships m
     JOIN users u ON u.id = m.user_id
     WHERE m.organisation_id = $1
     ORDER BY m.role DESC, m.full_name`,
    [orgId]
  );
  res.json(rows);
});

// ─── DELETE /api/org/:orgId/members/:userId ──────────────────────────────────
router.delete(
  '/members/:userId',
  requireAuth,
  requireRole('owner'),
  requireOrgAccess,
  async (req: Request, res: Response) => {
    const orgId = req.sessionUser!.organisationId;
    const { userId } = req.params;

    // Cannot remove yourself
    if (userId === req.sessionUser!.userId) {
      res.status(400).json({ error: 'Cannot remove your own membership.' });
      return;
    }

    const result = await getPool().query(
      `DELETE FROM memberships
       WHERE user_id = $1 AND organisation_id = $2 AND role = 'manager'`,
      [userId, orgId]
    );
    if (!result.rowCount) {
      res.status(404).json({ error: 'Manager not found in this organisation.' });
      return;
    }
    res.json({ removed: true });
  }
);

// ─── GET /api/org/:orgId/manager-contacts ────────────────────────────────────
router.get(
  '/manager-contacts',
  requireAuth,
  requireRole('owner'),
  requireOrgAccess,
  async (req: Request, res: Response) => {
    const orgId = req.sessionUser!.organisationId;
    const rows = await query(
      `SELECT id, name, phone, email, send_notification, created_at
       FROM manager_contacts
       WHERE organisation_id = $1
       ORDER BY name`,
      [orgId]
    );
    res.json(rows);
  }
);

// ─── POST /api/org/:orgId/manager-contacts ───────────────────────────────────
router.post(
  '/manager-contacts',
  requireAuth,
  requireRole('owner'),
  requireOrgAccess,
  async (req: Request, res: Response) => {
    const parse = ContactSchema.safeParse(req.body);
    if (!parse.success) {
      res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() });
      return;
    }
    const { name, phone, email, sendNotification } = parse.data;
    const orgId = req.sessionUser!.organisationId;
    const userId = req.sessionUser!.userId;

    try {
      const row = await queryOne<{ id: string }>(
        `INSERT INTO manager_contacts
           (organisation_id, owner_user_id, name, phone, email, send_notification)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (organisation_id, email) DO UPDATE
           SET name = EXCLUDED.name,
               phone = EXCLUDED.phone,
               send_notification = EXCLUDED.send_notification
         RETURNING id`,
        [orgId, userId, name.trim(), phone.trim(), email.toLowerCase().trim(), sendNotification]
      );
      res.status(201).json({ id: row?.id });
    } catch (err) {
      console.error('[manager-contacts/post]', (err as Error).message);
      res.status(500).json({ error: 'Failed to save contact.' });
    }
  }
);

// ─── DELETE /api/org/:orgId/manager-contacts/:contactId ──────────────────────
router.delete(
  '/manager-contacts/:contactId',
  requireAuth,
  requireRole('owner'),
  requireOrgAccess,
  async (req: Request, res: Response) => {
    const orgId = req.sessionUser!.organisationId;
    const result = await getPool().query(
      'DELETE FROM manager_contacts WHERE id = $1 AND organisation_id = $2',
      [req.params['contactId'], orgId]
    );
    if (!result.rowCount) {
      res.status(404).json({ error: 'Contact not found.' });
      return;
    }
    res.json({ removed: true });
  }
);

export default router;
