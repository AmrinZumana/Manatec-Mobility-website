import { Router, Request, Response } from 'express';
import { z } from 'zod';
import { queryOne } from '../db/pool.js';
import { testConnection } from '../db/pool.js';

const router = Router();

const ContactSchema = z.object({
  name: z.string().min(2).max(120),
  email: z.string().email(),
  subject: z.string().max(200).optional(),
  message: z.string().min(4).max(5000),
});

const DemoSchema = z.object({
  name: z.string().min(2).max(120),
  company: z.string().max(200).optional(),
  email: z.string().email(),
  phone: z.string().min(6).max(30),
  fleetSize: z.enum(['1–10 vehicles', '10–50 vehicles', '50–200 vehicles', '200+ vehicles'])
    .default('10–50 vehicles'),
  preferredDate: z.string().optional(),
  message: z.string().max(2000).optional(),
});

// ─── POST /api/contact (also handles POST / when mounted via app.post('/api/contact', ...)) ───
router.post(['/', '/contact'], async (req: Request, res: Response) => {
  const parse = ContactSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Please provide name, a valid email, and message (min 4 chars).' });
    return;
  }
  const { name, email, subject, message } = parse.data;

  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO contact_inquiries (name, email, subject, message)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [name.trim(), email.toLowerCase().trim(), subject?.trim() || null, message.trim()]
    );
    res.status(201).json({ ok: true, id: row?.id });
  } catch (err) {
    console.error('[contact]', (err as Error).message);
    // Still return success to the user — log internally
    res.status(202).json({
      ok: false,
      accepted: true,
      message: 'Inquiry received. Database persistence temporarily unavailable.',
    });
  }
});

// ─── POST /api/demo-request ───────────────────────────────────────────────────
router.post(['/', '/demo-request'], async (req: Request, res: Response) => {
  const parse = DemoSchema.safeParse(req.body);
  if (!parse.success) {
    res.status(400).json({ error: 'Please provide name, email and phone number.', details: parse.error.flatten() });
    return;
  }
  const { name, company, email, phone, fleetSize, preferredDate, message } = parse.data;

  try {
    const row = await queryOne<{ id: string }>(
      `INSERT INTO demo_requests (name, company, email, phone, fleet_size, preferred_date, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [
        name.trim(),
        company?.trim() || null,
        email.toLowerCase().trim(),
        phone.trim(),
        fleetSize,
        preferredDate || null,
        message?.trim() || null,
      ]
    );
    res.status(201).json({ ok: true, id: row?.id });
  } catch (err) {
    console.error('[demo-request]', (err as Error).message);
    res.status(202).json({
      ok: false,
      accepted: true,
      message: 'Demo request received. Database persistence temporarily unavailable.',
    });
  }
});

// ─── GET /api/health ─────────────────────────────────────────────────────────
router.get(['/', '/health'], async (_req: Request, res: Response) => {
  const dbOk = await testConnection();
  res.status(dbOk ? 200 : 503).json({
    status: dbOk ? 'ok' : 'degraded',
    service: 'manatec-mobility-api',
    database: dbOk ? 'connected' : 'unavailable',
    timestamp: new Date().toISOString(),
  });
});

export default router;
