import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { getPool, queryOne, query } from '../db/pool.js';
import { requireAuth, requireRole, requireOrgAccess } from '../middleware/auth.js';
import { requireDeviceKey } from '../middleware/deviceAuth.js';

const router = Router({ mergeParams: true });

// ─── Zod schemas ─────────────────────────────────────────────────────────────

const VehicleSchema = z.object({
  registrationNumber: z.string().min(2).max(20),
  vehicleType: z.string().max(60).optional().nullable(),
  make: z.string().max(80).optional().nullable(),
  model: z.string().max(80).optional().nullable(),
  status: z.enum(['active', 'inactive', 'maintenance']).default('active'),
  assignedEmployeeId: z.string().uuid().optional().nullable(),
});

const EmployeeSchema = z.object({
  fullName: z.string().min(2).max(120),
  phone: z.string().min(6).max(30).optional().nullable(),
  email: z.string().email().optional().nullable(),
  employeeCode: z.string().max(40).optional().nullable(),
  designation: z.string().max(80).optional().nullable(),
  experienceYears: z.number().min(0).max(80).optional().nullable(),
  licenseNumber: z.string().max(60).optional().nullable(),
});

const AlertSettingsSchema = z.object({
  minPressurePsi: z.number().min(0).max(300).nullable().optional(),
  maxPressurePsi: z.number().min(0).max(300).nullable().optional(),
  maxTemperatureC: z.number().min(-40).max(200).nullable().optional(),
  minBatteryPct: z.number().min(0).max(100).nullable().optional(),
  maxSpeedKmh: z.number().min(0).max(300).nullable().optional(),
  enabled: z.boolean().optional(),
});

const GeofenceSchema = z.object({
  name: z.string().min(2).max(120),
  boundaryGeojson: z.record(z.string(), z.unknown()),
});

const TyreReadingSchema = z.object({
  vehicleId: z.string().uuid(),
  position: z.string().min(1).max(20),
  pressurePsi: z.number().min(0).max(300),
  temperatureC: z.number().min(-40).max(200),
  recordedAt: z.string().optional(),
});

const DeviceKeySchema = z.object({ label: z.string().min(2).max(80) });

// ─── Helpers ─────────────────────────────────────────────────────────────────

function orgFilter(orgId: string) { return orgId; }

// ─── VEHICLES ────────────────────────────────────────────────────────────────

router.get('/vehicles', requireAuth, requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = orgFilter(req.sessionUser!.organisationId);
  const rows = await query(
    `SELECT v.id, v.registration_number, v.vehicle_type, v.make, v.model,
            COALESCE(v.status, 'active') AS status,
            v.assigned_employee_id, e.full_name AS assigned_employee_name,
            lr.pressure_psi AS last_pressure_psi,
            lr.temperature_c AS last_temperature_c,
            lr.recorded_at AS last_telemetry_at,
            v.created_at, v.updated_at
     FROM vehicles v
     LEFT JOIN employees e ON e.id = v.assigned_employee_id
     LEFT JOIN LATERAL (
       SELECT pressure_psi, temperature_c, recorded_at
       FROM tyre_readings tr
       WHERE tr.vehicle_id = v.id
       ORDER BY tr.recorded_at DESC
       LIMIT 1
     ) lr ON TRUE
     WHERE v.organisation_id = $1
     ORDER BY v.registration_number`,
    [orgId]
  );
  res.json(rows);
});

router.post('/vehicles', requireAuth, requireRole('manager'), requireOrgAccess, async (req: Request, res: Response) => {
  const parse = VehicleSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() });
    return;
  }
  const { registrationNumber, vehicleType, make, model, status, assignedEmployeeId } = parse.data;
  const orgId = req.sessionUser!.organisationId;

  if (assignedEmployeeId) {
    const emp = await queryOne('SELECT id FROM employees WHERE id = $1 AND organisation_id = $2', [assignedEmployeeId, orgId]);
    if (!emp) {
      res.status(400).json({ error: 'Assigned employee does not belong to this organisation.' });
      return;
    }
  }

  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO vehicles (organisation_id, registration_number, vehicle_type, make, model, status, assigned_employee_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id`,
      [
        orgId,
        registrationNumber.trim().toUpperCase(),
        vehicleType?.trim() || null,
        make?.trim() || null,
        model?.trim() || null,
        status,
        assignedEmployeeId || null,
      ]
    );
    res.status(201).json({ id: row?.id });
  } catch (err) {
    const e = err as Error & { constraint?: string };
    if (e.message.includes('unique') || e.constraint?.includes('unique')) {
      res.status(409).json({ error: 'Registration number already exists.' });
      return;
    }
    console.error('[vehicles/post]', e.message);
    res.status(500).json({ error: 'Failed to create vehicle.' });
  }
});

router.patch('/vehicles/:vehicleId', requireAuth, requireRole('manager'), requireOrgAccess, async (req: Request, res: Response) => {
  const parse = VehicleSchema.partial().safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.' });
    return;
  }
  const orgId = req.sessionUser!.organisationId;
  const { vehicleId } = req.params;
  const { registrationNumber, vehicleType, make, model, status, assignedEmployeeId } = parse.data;

  const existing = await queryOne(
    'SELECT id FROM vehicles WHERE id = $1 AND organisation_id = $2',
    [vehicleId, orgId]
  );
  if (!existing) {
    res.status(404).json({ error: 'Vehicle not found.' });
    return;
  }

  if (assignedEmployeeId) {
    const emp = await queryOne('SELECT id FROM employees WHERE id = $1 AND organisation_id = $2', [assignedEmployeeId, orgId]);
    if (!emp) {
      res.status(400).json({ error: 'Assigned employee does not belong to this organisation.' });
      return;
    }
  }

  const fields: string[] = [];
  const vals: unknown[] = [];
  let i = 1;
  if (registrationNumber !== undefined) { fields.push(`registration_number = $${i++}`); vals.push(registrationNumber.trim().toUpperCase()); }
  if (vehicleType !== undefined) { fields.push(`vehicle_type = $${i++}`); vals.push(vehicleType?.trim() || null); }
  if (make !== undefined) { fields.push(`make = $${i++}`); vals.push(make?.trim() || null); }
  if (model !== undefined) { fields.push(`model = $${i++}`); vals.push(model?.trim() || null); }
  if (status !== undefined) { fields.push(`status = $${i++}`); vals.push(status); }
  if (assignedEmployeeId !== undefined) { fields.push(`assigned_employee_id = $${i++}`); vals.push(assignedEmployeeId || null); }
  if (!fields.length) { res.json({ updated: false }); return; }

  vals.push(vehicleId, orgId);
  await getPool().query(
    `UPDATE vehicles SET ${fields.join(', ')} WHERE id = $${i++} AND organisation_id = $${i}`,
    vals
  );
  res.json({ updated: true });
});

router.delete('/vehicles/:vehicleId', requireAuth, requireRole('owner'), requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const result = await getPool().query(
    'DELETE FROM vehicles WHERE id = $1 AND organisation_id = $2',
    [req.params['vehicleId'], orgId]
  );
  if (!result.rowCount) { res.status(404).json({ error: 'Vehicle not found.' }); return; }
  res.json({ removed: true });
});

// ─── EMPLOYEES ───────────────────────────────────────────────────────────────

router.get('/employees', requireAuth, requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const rows = await query(
    `SELECT e.id, e.full_name, e.phone, e.email,
            e.employee_code, e.designation, e.experience_years, e.license_number,
            v.id AS assigned_vehicle_id, v.registration_number AS assigned_vehicle_reg,
            e.created_at, e.updated_at
     FROM employees e
     LEFT JOIN vehicles v ON v.assigned_employee_id = e.id AND v.organisation_id = e.organisation_id
     WHERE e.organisation_id = $1
     ORDER BY e.full_name`,
    [orgId]
  );
  res.json(rows);
});

router.post('/employees', requireAuth, requireRole('manager'), requireOrgAccess, async (req: Request, res: Response) => {
  const parse = EmployeeSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() });
    return;
  }
  const { fullName, phone, email, employeeCode, designation, experienceYears, licenseNumber } = parse.data;
  const orgId = req.sessionUser!.organisationId;
  const row = await queryOne<{ id: string }>(
    `INSERT INTO employees (organisation_id, full_name, phone, email, employee_code, designation, experience_years, license_number)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [
      orgId,
      fullName.trim(),
      phone?.trim() || null,
      email?.toLowerCase().trim() || null,
      employeeCode?.trim() || null,
      designation?.trim() || null,
      experienceYears ?? null,
      licenseNumber?.trim() || null,
    ]
  );
  res.status(201).json({ id: row?.id });
});

router.patch('/employees/:employeeId', requireAuth, requireRole('manager'), requireOrgAccess, async (req: Request, res: Response) => {
  const parse = EmployeeSchema.partial().safeParse(req.body);
  if (!parse.success) { res.status(400).json({ error: 'Validation failed.' }); return; }
  const orgId = req.sessionUser!.organisationId;
  const { employeeId } = req.params;

  const existing = await queryOne('SELECT id FROM employees WHERE id = $1 AND organisation_id = $2', [employeeId, orgId]);
  if (!existing) { res.status(404).json({ error: 'Employee not found.' }); return; }

  const fields: string[] = []; const vals: unknown[] = []; let i = 1;
  if (parse.data.fullName !== undefined) { fields.push(`full_name = $${i++}`); vals.push(parse.data.fullName.trim()); }
  if (parse.data.phone !== undefined) { fields.push(`phone = $${i++}`); vals.push(parse.data.phone?.trim() || null); }
  if (parse.data.email !== undefined) { fields.push(`email = $${i++}`); vals.push(parse.data.email?.toLowerCase().trim() || null); }
  if (parse.data.employeeCode !== undefined) { fields.push(`employee_code = $${i++}`); vals.push(parse.data.employeeCode?.trim() || null); }
  if (parse.data.designation !== undefined) { fields.push(`designation = $${i++}`); vals.push(parse.data.designation?.trim() || null); }
  if (parse.data.experienceYears !== undefined) { fields.push(`experience_years = $${i++}`); vals.push(parse.data.experienceYears ?? null); }
  if (parse.data.licenseNumber !== undefined) { fields.push(`license_number = $${i++}`); vals.push(parse.data.licenseNumber?.trim() || null); }
  if (!fields.length) { res.json({ updated: false }); return; }

  vals.push(employeeId, orgId);
  await getPool().query(`UPDATE employees SET ${fields.join(', ')} WHERE id = $${i++} AND organisation_id = $${i}`, vals);
  res.json({ updated: true });
});

router.delete('/employees/:employeeId', requireAuth, requireRole('owner'), requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const result = await getPool().query(
    'DELETE FROM employees WHERE id = $1 AND organisation_id = $2',
    [req.params['employeeId'], orgId]
  );
  if (!result.rowCount) { res.status(404).json({ error: 'Employee not found.' }); return; }
  res.json({ removed: true });
});

// ─── ALERTS ──────────────────────────────────────────────────────────────────

router.get('/alerts', requireAuth, requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const severity = typeof req.query['severity'] === 'string' ? req.query['severity'] : undefined;
  const status = typeof req.query['status'] === 'string' ? req.query['status'] : undefined;

  const conds: string[] = ['v.organisation_id = $1'];
  const vals: unknown[] = [orgId];
  let i = 2;
  if (severity && ['OK', 'WARN', 'BAD'].includes(severity)) {
    conds.push(`a.severity = $${i++}`);
    vals.push(severity);
  }
  if (status === 'open') conds.push('a.acknowledged = FALSE');
  if (status === 'acknowledged') conds.push('a.acknowledged = TRUE');

  const rows = await query(
    `SELECT a.id, a.vehicle_id, v.registration_number,
            a.severity, COALESCE(a.category, 'general') AS category,
            a.message, a.acknowledged,
            a.acknowledged_by, a.acknowledged_at, a.created_at
     FROM alerts a
     JOIN vehicles v ON v.id = a.vehicle_id
     WHERE ${conds.join(' AND ')}
     ORDER BY a.created_at DESC
     LIMIT 200`,
    vals
  );
  res.json(rows);
});

// ─── VEHICLE ALERT SETTINGS ──────────────────────────────────────────────────

router.get('/vehicles/:vehicleId/alert-settings', requireAuth, requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const { vehicleId } = req.params;

  const vehicle = await queryOne('SELECT id FROM vehicles WHERE id = $1 AND organisation_id = $2', [vehicleId, orgId]);
  if (!vehicle) { res.status(404).json({ error: 'Vehicle not found.' }); return; }

  const settings = await queryOne(
    `SELECT vehicle_id, min_pressure_psi, max_pressure_psi, max_temperature_c,
            min_battery_pct, max_speed_kmh, enabled, updated_at
     FROM vehicle_alert_settings
     WHERE vehicle_id = $1 AND organisation_id = $2`,
    [vehicleId, orgId]
  );
  res.json(
    settings ?? {
      vehicle_id: vehicleId,
      min_pressure_psi: null,
      max_pressure_psi: null,
      max_temperature_c: null,
      min_battery_pct: null,
      max_speed_kmh: null,
      enabled: true,
      updated_at: null,
    }
  );
});

router.put('/vehicles/:vehicleId/alert-settings', requireAuth, requireRole('manager'), requireOrgAccess, async (req: Request, res: Response) => {
  const parse = AlertSettingsSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() });
    return;
  }
  const orgId = req.sessionUser!.organisationId;
  const userId = req.sessionUser!.userId;
  const { vehicleId } = req.params;

  const vehicle = await queryOne('SELECT id FROM vehicles WHERE id = $1 AND organisation_id = $2', [vehicleId, orgId]);
  if (!vehicle) { res.status(404).json({ error: 'Vehicle not found.' }); return; }

  const d = parse.data;
  const saved = await queryOne(
    `INSERT INTO vehicle_alert_settings
       (organisation_id, vehicle_id, min_pressure_psi, max_pressure_psi, max_temperature_c, min_battery_pct, max_speed_kmh, enabled, updated_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (vehicle_id) DO UPDATE SET
       min_pressure_psi = EXCLUDED.min_pressure_psi,
       max_pressure_psi = EXCLUDED.max_pressure_psi,
       max_temperature_c = EXCLUDED.max_temperature_c,
       min_battery_pct = EXCLUDED.min_battery_pct,
       max_speed_kmh = EXCLUDED.max_speed_kmh,
       enabled = EXCLUDED.enabled,
       updated_by = EXCLUDED.updated_by
     RETURNING vehicle_id, min_pressure_psi, max_pressure_psi, max_temperature_c, min_battery_pct, max_speed_kmh, enabled, updated_at`,
    [
      orgId,
      vehicleId,
      d.minPressurePsi ?? null,
      d.maxPressurePsi ?? null,
      d.maxTemperatureC ?? null,
      d.minBatteryPct ?? null,
      d.maxSpeedKmh ?? null,
      d.enabled ?? true,
      userId,
    ]
  );
  res.json({ ok: true, settings: saved });
});

router.patch('/alerts/:alertId/acknowledge', requireAuth, requireRole('manager'), requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const userId = req.sessionUser!.userId;
  const result = await getPool().query(
    `UPDATE alerts SET acknowledged = TRUE, acknowledged_by = $1, acknowledged_at = now()
     WHERE id = $2
       AND vehicle_id IN (SELECT id FROM vehicles WHERE organisation_id = $3)
       AND acknowledged = FALSE`,
    [userId, req.params['alertId'], orgId]
  );
  if (!result.rowCount) { res.status(404).json({ error: 'Alert not found or already acknowledged.' }); return; }
  res.json({ acknowledged: true });
});

// ─── TYRE READINGS ───────────────────────────────────────────────────────────

router.get('/tyre-readings', requireAuth, requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const limit = Math.min(Number(req.query['limit'] ?? 100), 500);
  const vehicleId = req.query['vehicleId'] as string | undefined;

  const rows = await query(
    `SELECT t.id, t.vehicle_id, v.registration_number,
            t.position, t.pressure_psi, t.temperature_c, t.recorded_at
     FROM tyre_readings t
     JOIN vehicles v ON v.id = t.vehicle_id
     WHERE v.organisation_id = $1
       ${vehicleId ? 'AND t.vehicle_id = $3' : ''}
     ORDER BY t.recorded_at DESC
     LIMIT $2`,
    vehicleId ? [orgId, limit, vehicleId] : [orgId, limit]
  );
  res.json(rows);
});

// ─── GEOFENCES ───────────────────────────────────────────────────────────────

router.get('/geofences', requireAuth, requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const rows = await query(
    'SELECT id, name, boundary_geojson, created_at, updated_at FROM geofences WHERE organisation_id = $1 ORDER BY name',
    [orgId]
  );
  res.json(rows);
});

router.post('/geofences', requireAuth, requireRole('owner'), requireOrgAccess, async (req: Request, res: Response) => {
  const parse = GeofenceSchema.safeParse(req.body);
  if (!parse.success) { res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() }); return; }
  const orgId = req.sessionUser!.organisationId;
  const row = await queryOne<{ id: string }>(
    'INSERT INTO geofences (organisation_id, name, boundary_geojson) VALUES ($1, $2, $3) RETURNING id',
    [orgId, parse.data.name.trim(), JSON.stringify(parse.data.boundaryGeojson)]
  );
  res.status(201).json({ id: row?.id });
});

router.patch('/geofences/:geofenceId', requireAuth, requireRole('owner'), requireOrgAccess, async (req: Request, res: Response) => {
  const parse = GeofenceSchema.partial().safeParse(req.body);
  if (!parse.success) { res.status(400).json({ error: 'Validation failed.' }); return; }
  const orgId = req.sessionUser!.organisationId;

  const fields: string[] = []; const vals: unknown[] = []; let i = 1;
  if (parse.data.name !== undefined) { fields.push(`name = $${i++}`); vals.push(parse.data.name.trim()); }
  if (parse.data.boundaryGeojson !== undefined) { fields.push(`boundary_geojson = $${i++}`); vals.push(JSON.stringify(parse.data.boundaryGeojson)); }
  if (!fields.length) { res.json({ updated: false }); return; }

  vals.push(req.params['geofenceId'], orgId);
  const result = await getPool().query(
    `UPDATE geofences SET ${fields.join(', ')} WHERE id = $${i++} AND organisation_id = $${i}`,
    vals
  );
  if (!result.rowCount) { res.status(404).json({ error: 'Geofence not found.' }); return; }
  res.json({ updated: true });
});

router.delete('/geofences/:geofenceId', requireAuth, requireRole('owner'), requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const result = await getPool().query(
    'DELETE FROM geofences WHERE id = $1 AND organisation_id = $2',
    [req.params['geofenceId'], orgId]
  );
  if (!result.rowCount) { res.status(404).json({ error: 'Geofence not found.' }); return; }
  res.json({ removed: true });
});

// ─── DEVICE API KEYS ─────────────────────────────────────────────────────────

router.get('/device-keys', requireAuth, requireRole('owner'), requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const rows = await query(
    'SELECT id, label, is_active, last_used_at, created_at FROM device_api_keys WHERE organisation_id = $1 ORDER BY created_at',
    [orgId]
  );
  res.json(rows);
});

router.post('/device-keys', requireAuth, requireRole('owner'), requireOrgAccess, async (req: Request, res: Response) => {
  const parse = DeviceKeySchema.safeParse(req.body);
  if (!parse.success) { res.status(400).json({ error: 'Validation failed.' }); return; }
  const orgId = req.sessionUser!.organisationId;
  const userId = req.sessionUser!.userId;
  const { generateTokenPair, hashToken: ht } = await import('../auth/tokens.js');
  const { raw, hash } = generateTokenPair(32);
  void ht; // used via alias
  const row = await queryOne<{ id: string }>(
    'INSERT INTO device_api_keys (organisation_id, key_hash, label, created_by) VALUES ($1, $2, $3, $4) RETURNING id',
    [orgId, hash, parse.data.label.trim(), userId]
  );
  // Raw key shown exactly once
  res.status(201).json({ id: row?.id, key: `mk_${raw}`, warning: 'Store this key securely — it cannot be retrieved again.' });
});

router.delete('/device-keys/:keyId', requireAuth, requireRole('owner'), requireOrgAccess, async (req: Request, res: Response) => {
  const orgId = req.sessionUser!.organisationId;
  const result = await getPool().query(
    'UPDATE device_api_keys SET is_active = FALSE WHERE id = $1 AND organisation_id = $2',
    [req.params['keyId'], orgId]
  );
  if (!result.rowCount) { res.status(404).json({ error: 'Key not found.' }); return; }
  res.json({ deactivated: true });
});

// ─── DEVICE TYRE READING INGEST ──────────────────────────────────────────────
// This route is mounted at /api/ingest (not under /org/:orgId)
// but we export a separate handler for it

export async function handleTyreReadingIngest(req: Request, res: Response): Promise<void> {
  const parse = TyreReadingSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Validation failed.', details: parse.error.flatten() });
    return;
  }
  const orgId = req.deviceOrgId!;
  const { vehicleId, position, pressurePsi, temperatureC, recordedAt } = parse.data;

  // Verify vehicle belongs to the device's org
  const vehicle = await queryOne(
    'SELECT id FROM vehicles WHERE id = $1 AND organisation_id = $2',
    [vehicleId, orgId]
  );
  if (!vehicle) {
    res.status(403).json({ error: 'Vehicle does not belong to this device key organisation.' });
    return;
  }

  await queryOne(
    `INSERT INTO tyre_readings (vehicle_id, position, pressure_psi, temperature_c, recorded_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [vehicleId, position, pressurePsi, temperatureC, recordedAt ? new Date(recordedAt) : new Date()]
  );
  res.status(201).json({ recorded: true });
}

export { requireDeviceKey };
export default router;
