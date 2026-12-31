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

const UpdateOrgSchema = z.object({
  name: z.string().min(2).max(200),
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

// ─── PATCH /api/org/:orgId ────────────────────────────────────────────────────
router.patch('/', requireAuth, requireRole('owner'), requireOrgAccess, async (req: Request, res: Response) => {
  const parse = UpdateOrgSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Organisation name must be at least 2 characters.' });
    return;
  }
  const orgId = req.sessionUser!.organisationId;
  await getPool().query(
    'UPDATE organisations SET name = $1 WHERE id = $2',
    [parse.data.name.trim(), orgId]
  );
  res.json({ updated: true, name: parse.data.name.trim() });
});

// ─── GET /api/org/:orgId/dashboard ───────────────────────────────────────────
router.get('/dashboard', requireAuth, requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;

  const [vehicleStats, empCount, geoCount, alertStats, recentAlerts, typeDist, latestReadings] =
    await Promise.all([
      queryOne<{
        total: string;
        active: string;
        inactive: string;
        maintenance: string;
      }>(
        `SELECT
           COUNT(*)::TEXT AS total,
           COUNT(*) FILTER (WHERE COALESCE(status, 'active') = 'active')::TEXT AS active,
           COUNT(*) FILTER (WHERE status = 'inactive')::TEXT AS inactive,
           COUNT(*) FILTER (WHERE status = 'maintenance')::TEXT AS maintenance
         FROM vehicles WHERE organisation_id = $1`,
        [orgId]
      ),
      queryOne<{ cnt: string }>(
        'SELECT COUNT(*)::TEXT AS cnt FROM employees WHERE organisation_id = $1',
        [orgId]
      ),
      queryOne<{ cnt: string }>(
        'SELECT COUNT(*)::TEXT AS cnt FROM geofences WHERE organisation_id = $1',
        [orgId]
      ),
      queryOne<{ unack: string; vehicles_with_alerts: string }>(
        `SELECT
           COUNT(*) FILTER (WHERE a.acknowledged = FALSE)::TEXT AS unack,
           COUNT(DISTINCT a.vehicle_id) FILTER (WHERE a.acknowledged = FALSE)::TEXT AS vehicles_with_alerts
         FROM alerts a
         JOIN vehicles v ON v.id = a.vehicle_id
         WHERE v.organisation_id = $1`,
        [orgId]
      ),
      query(
        `SELECT a.id, a.vehicle_id, v.registration_number, a.severity, a.category, a.message,
                a.acknowledged, a.created_at
         FROM alerts a
         JOIN vehicles v ON v.id = a.vehicle_id
         WHERE v.organisation_id = $1
         ORDER BY a.created_at DESC
         LIMIT 6`,
        [orgId]
      ),
      query<{ label: string; count: string }>(
        `SELECT COALESCE(NULLIF(trim(vehicle_type), ''), 'Unspecified') AS label,
                COUNT(*)::TEXT AS count
         FROM vehicles
         WHERE organisation_id = $1
         GROUP BY 1
         ORDER BY COUNT(*) DESC
         LIMIT 8`,
        [orgId]
      ),
      query(
        `SELECT t.id, t.vehicle_id, v.registration_number, t.position,
                t.pressure_psi, t.temperature_c, t.recorded_at
         FROM tyre_readings t
         JOIN vehicles v ON v.id = t.vehicle_id
         WHERE v.organisation_id = $1
         ORDER BY t.recorded_at DESC
         LIMIT 6`,
        [orgId]
      ),
    ]);

  res.json({
    kpis: {
      totalVehicles: Number(vehicleStats?.total ?? 0),
      activeVehicles: Number(vehicleStats?.active ?? 0),
      inactiveVehicles: Number(vehicleStats?.inactive ?? 0),
      maintenanceVehicles: Number(vehicleStats?.maintenance ?? 0),
      vehiclesWithAlerts: Number(alertStats?.vehicles_with_alerts ?? 0),
      unacknowledgedAlerts: Number(alertStats?.unack ?? 0),
      totalEmployees: Number(empCount?.cnt ?? 0),
      activeGeofences: Number(geoCount?.cnt ?? 0),
    },
    recentAlerts,
    vehicleDistribution: typeDist.map((d) => ({ label: d.label, count: Number(d.count) })),
    latestReadings,
  });
});

// ─── GET /api/org/:orgId/invites ─────────────────────────────────────────────
router.get(
  '/invites',
  requireAuth,
  requireRole('owner'),
  requireOrgAccess,
  async (req: Request, res: Response) => {
    const orgId = req.sessionUser!.organisationId;
    const rows = await query(
      `SELECT id, email, role, expires_at, used_at, revoked_at, created_at
       FROM role_invites
       WHERE organisation_id = $1
       ORDER BY created_at DESC
       LIMIT 50`,
      [orgId]
    );
    res.json(rows);
  }
);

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
