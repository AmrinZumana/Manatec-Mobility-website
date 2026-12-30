import { Request, Response, NextFunction } from 'express';
import { queryOne } from '../db/pool.js';
import { hashToken } from '../auth/tokens.js';

declare global {
  namespace Express {
    interface Request {
      deviceOrgId?: string;
    }
  }
}

export async function requireDeviceKey(
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> {
  const rawKey = req.headers['x-device-key'];
  if (!rawKey || typeof rawKey !== 'string') {
    res.status(401).json({ error: 'Missing X-Device-Key header.' });
    return;
  }
  const hash = hashToken(rawKey);
  const key = await queryOne<{ organisation_id: string }>(
    `SELECT organisation_id FROM device_api_keys
     WHERE key_hash = $1 AND is_active = TRUE`,
    [hash]
  );
  if (!key) {
    res.status(401).json({ error: 'Invalid or inactive device key.' });
    return;
  }
  // Update last_used_at asynchronously
  void queryOne(
    'UPDATE device_api_keys SET last_used_at = now() WHERE key_hash = $1',
    [hash]
  );
  req.deviceOrgId = key.organisation_id;
  next();
}
