import type { NextFunction, Request, Response } from 'express';
import type { Permission } from '@ivf/shared';
import { resolveSession, type AuthUser } from './auth.service';
import { forbidden, HttpError } from '../common/errors';
import { prisma } from '../db';
import { getSecuritySettings } from '../settings/settings.service';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const SESSION_COOKIE = 'ivf_session';

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const token = req.cookies?.[SESSION_COOKIE];
    if (!token) throw new HttpError(401, 'unauthenticated');
    const user = await resolveSession(token);
    if (!user) throw new HttpError(401, 'session_expired');
    req.user = user;
    next();
  } catch (e) {
    next(e);
  }
}

/** Requires ALL listed permissions. */
export const requirePermission =
  (...perms: Permission[]) =>
  (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new HttpError(401, 'unauthenticated'));
    if (!perms.every((p) => req.user!.permissions.has(p))) return next(forbidden());
    next();
  };

export const can = (req: Request, perm: Permission) => !!req.user?.permissions.has(perm);

/**
 * CSRF defence in depth (cookies are already SameSite=Strict): state-changing
 * requests must carry the custom header that only our own frontend sends.
 */
export function csrfGuard(req: Request, _res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  if (req.get('x-requested-with') !== 'ivf-app') return next(new HttpError(403, 'csrf_check_failed'));
  next();
}

/**
 * When an administrator requires two-factor authentication, users without it can only reach
 * their own profile/2FA setup until they enrol.
 */
export async function enforceMfa(req: Request, _res: Response, next: NextFunction) {
  try {
    if (!req.user) return next();
    const { requireMfa } = await getSecuritySettings();
    if (!requireMfa) return next();
    const allowed = req.path.startsWith('/auth/') || req.path === '/settings/system' || req.path === '/settings/notifications';
    if (allowed) return next();
    const u = await prisma.user.findUnique({ where: { id: req.user.id }, select: { mfaEnabledAt: true } });
    if (!u?.mfaEnabledAt) throw new HttpError(403, 'mfa_setup_required');
    next();
  } catch (e) {
    next(e);
  }
}
