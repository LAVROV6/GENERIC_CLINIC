import argon2 from 'argon2';
import jwt from 'jsonwebtoken';
import { config } from '../config';
import { prisma } from '../db';
import type { Permission, RoleKey } from '@ivf/shared';

// OWASP-recommended Argon2id parameters (19 MiB, 2 iterations, 1 lane).
const ARGON_OPTS = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;
export const hashPassword = (pw: string) => argon2.hash(pw, ARGON_OPTS);
export const verifyPassword = (hash: string, pw: string) => argon2.verify(hash, pw).catch(() => false);

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;
// Used to keep timing similar when the e-mail does not exist.
let dummyHash: string | null = null;

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  interfaceLanguage: string;
  roles: RoleKey[];
  permissions: Set<Permission>;
  sessionId: string;
}

export async function authenticate(email: string, password: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    dummyHash ??= await hashPassword('dummy-password-for-timing');
    await verifyPassword(dummyHash, password);
    return { ok: false as const, reason: 'invalid_credentials' };
  }
  if (!user.isActive) return { ok: false as const, reason: 'invalid_credentials' };
  if (user.lockedUntil && user.lockedUntil > new Date()) return { ok: false as const, reason: 'account_locked' };
  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) {
    const failed = user.failedLogins + 1;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLogins: failed >= MAX_FAILED_LOGINS ? 0 : failed,
        lockedUntil: failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null,
      },
    });
    return { ok: false as const, reason: failed >= MAX_FAILED_LOGINS ? 'account_locked' : 'invalid_credentials', userId: user.id };
  }
  await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
  return { ok: true as const, user };
}

export async function createSession(userId: string, ip?: string, userAgent?: string) {
  const expiresAt = new Date(Date.now() + config.SESSION_TTL_HOURS * 3600_000);
  const session = await prisma.session.create({ data: { userId, expiresAt, ip, userAgent: userAgent?.slice(0, 300) } });
  const token = jwt.sign({ sid: session.id }, config.JWT_SECRET, {
    subject: userId,
    expiresIn: config.SESSION_TTL_HOURS * 3600,
    algorithm: 'HS256',
  });
  return { token, expiresAt };
}

export async function resolveSession(token: string): Promise<AuthUser | null> {
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
  } catch {
    return null;
  }
  const session = await prisma.session.findUnique({
    where: { id: String(payload.sid) },
    include: { user: { include: { roles: { include: { role: { include: { permissions: { include: { permission: true } } } } } } } } },
  });
  const now = Date.now();
  if (!session || session.revokedAt || session.expiresAt.getTime() < now || session.userId !== payload.sub) return null;
  if (now - session.lastSeenAt.getTime() > config.SESSION_IDLE_MINUTES * 60_000) {
    await prisma.session.update({ where: { id: session.id }, data: { revokedAt: new Date() } });
    return null;
  }
  if (!session.user.isActive) return null;
  if (now - session.lastSeenAt.getTime() > 60_000) {
    await prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: new Date() } });
  }
  const permissions = new Set<Permission>();
  for (const ur of session.user.roles) for (const rp of ur.role.permissions) permissions.add(rp.permission.key as Permission);
  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    interfaceLanguage: session.user.interfaceLanguage,
    roles: session.user.roles.map((r) => r.role.key as RoleKey),
    permissions,
    sessionId: session.id,
  };
}

export const revokeSession = (id: string) => prisma.session.update({ where: { id }, data: { revokedAt: new Date() } });

/** Read-only session check (does not refresh lastSeenAt, so it never counts as user activity). */
export async function sessionStillValid(sessionId: string): Promise<boolean> {
  const s = await prisma.session.findUnique({ where: { id: sessionId }, select: { revokedAt: true, expiresAt: true, lastSeenAt: true, user: { select: { isActive: true } } } });
  const now = Date.now();
  return !!s && !s.revokedAt && s.user.isActive && s.expiresAt.getTime() > now && now - s.lastSeenAt.getTime() <= config.SESSION_IDLE_MINUTES * 60_000;
}
