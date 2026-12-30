import { Request, Response, NextFunction } from 'express';
import { SESSION_COOKIE, validateSession, SessionUser } from '../auth/sessions.js';

// Extend Express Request with session user
declare global {
  namespace Express {
    interface Request {
      sessionUser?: SessionUser;
      sessionToken?: string;
    }
  }
}

/** Require a valid authenticated session. Attaches req.sessionUser. */
export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const raw = req.cookies?.[SESSION_COOKIE];
  if (!raw) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }

  validateSession(raw).then((user) => {
    if (!user) {
      res.status(401).json({ error: 'Session expired or invalid.' });
      return;
    }
    req.sessionUser = user;
    req.sessionToken = raw;
    next();
  }).catch(() => {
    res.status(500).json({ error: 'Session validation error.' });
  });
}

/** Require a minimum role for the route. Must come after requireAuth. */
export function requireRole(minRole: 'owner' | 'manager') {
  return function(req: Request, res: Response, next: NextFunction): void {
    const user = req.sessionUser;
    if (!user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    const rank = { owner: 2, manager: 1 };
    if ((rank[user.role] ?? 0) < rank[minRole]) {
      res.status(403).json({ error: 'Insufficient permissions.' });
      return;
    }
    next();
  };
}

/** Verify the session's active org matches the :orgId URL param.
 *  Must come after requireAuth. */
export function requireOrgAccess(req: Request, res: Response, next: NextFunction): void {
  const user = req.sessionUser;
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const orgId = req.params['orgId'];
  if (!orgId) {
    next();
    return;
  }
  if (orgId !== user.organisationId) {
    res.status(403).json({ error: 'Organisation access denied.' });
    return;
  }
  next();
}
