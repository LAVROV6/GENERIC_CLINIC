import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { changePasswordSchema, loginSchema, LANGUAGES, mfaCodeSchema, mfaLoginSchema } from '@ivf/shared';
import jwt from 'jsonwebtoken';
import argon2 from 'argon2';
import { decryptText, encryptText } from '../common/crypto';
import { generateRecoveryCodes, generateSecret, otpauthUrl, verifyTotp } from './totp';
import { getClinicSettings, getSecuritySettings } from '../settings/settings.service';
import { z } from 'zod';
import { ah, HttpError } from '../common/errors';
import { audit } from '../common/audit';
import { config } from '../config';
import { prisma } from '../db';
import { authenticate, createSession, hashPassword, LOCK_MINUTES, MAX_FAILED_LOGINS, resolveSession, revokeSession, verifyPassword } from './auth.service';
import { requireAuth, SESSION_COOKIE } from './middleware';
import { closeSessionStreams } from '../events/events';

export const authRouter = Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: config.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'too_many_attempts' },
});

const cookieOpts = () => ({
  httpOnly: true,
  secure: config.cookieSecure,
  sameSite: 'strict' as const,
  path: '/',
});

const me = (u: Express.Request['user']) =>
  u && { id: u.id, email: u.email, name: u.name, interfaceLanguage: u.interfaceLanguage, roles: u.roles, permissions: [...u.permissions] };

const startSession = async (req: Express.Request & { ip?: string; get: (h: string) => string | undefined }, res: import('express').Response, userId: string) => {
  const { token, expiresAt } = await createSession(userId, req.ip, req.get('user-agent'));
  res.cookie(SESSION_COOKIE, token, { ...cookieOpts(), expires: expiresAt });
};

authRouter.post(
  '/login',
  loginLimiter,
  ah(async (req, res) => {
    const { email, password } = loginSchema.parse(req.body);
    const result = await authenticate(email, password);
    if (!result.ok) {
      await audit(req, { action: 'login_failed', entity: 'user', entityId: result.userId ?? null, details: { email, reason: result.reason } });
      throw new HttpError(401, result.reason);
    }
    req.user = { id: result.user.id } as Express.Request['user'];
    if (result.user.mfaEnabledAt) {
      // Password is right; a short-lived ticket lets the browser finish with the authenticator code.
      const mfaToken = jwt.sign({ purpose: 'mfa' }, config.JWT_SECRET, { subject: result.user.id, expiresIn: 300, algorithm: 'HS256' });
      await audit(req, { action: 'login_password_ok_mfa_pending', entity: 'user', entityId: result.user.id });
      return res.json({ mfaRequired: true, mfaToken });
    }
    await startSession(req, res, result.user.id);
    await audit(req, { action: 'login', entity: 'user', entityId: result.user.id });
    res.json({ ok: true });
  }),
);

authRouter.post(
  '/login/mfa',
  loginLimiter,
  ah(async (req, res) => {
    const { mfaToken, code } = mfaLoginSchema.parse(req.body);
    let userId: string;
    try {
      const p = jwt.verify(mfaToken, config.JWT_SECRET, { algorithms: ['HS256'] }) as jwt.JwtPayload;
      if (p.purpose !== 'mfa' || !p.sub) throw new Error();
      userId = p.sub;
    } catch {
      throw new HttpError(401, 'mfa_expired');
    }
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isActive || !user.mfaEnabledAt || !user.mfaSecretEncrypted) throw new HttpError(401, 'invalid_credentials');
    if (user.lockedUntil && user.lockedUntil > new Date()) throw new HttpError(401, 'account_locked');
    req.user = { id: user.id } as Express.Request['user'];
    let ok = verifyTotp(decryptText(user.mfaSecretEncrypted), code);
    let usedRecovery = false;
    if (!ok && /^[0-9a-f]{5}-[0-9a-f]{5}$/i.test(code.trim())) {
      for (const [i, h] of user.mfaRecoveryHashes.entries()) {
        if (await argon2.verify(h, code.trim().toLowerCase()).catch(() => false)) {
          ok = true; usedRecovery = true;
          await prisma.user.update({ where: { id: user.id }, data: { mfaRecoveryHashes: user.mfaRecoveryHashes.filter((_, j) => j !== i) } });
          break;
        }
      }
    }
    if (!ok) {
      const failed = user.failedLogins + 1;
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: failed >= MAX_FAILED_LOGINS ? 0 : failed, lockedUntil: failed >= MAX_FAILED_LOGINS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null },
      });
      await audit(req, { action: 'login_failed', entity: 'user', entityId: user.id, details: { reason: 'invalid_mfa_code' } });
      throw new HttpError(401, 'invalid_mfa_code');
    }
    await prisma.user.update({ where: { id: user.id }, data: { failedLogins: 0, lockedUntil: null, lastLoginAt: new Date() } });
    await startSession(req, res, user.id);
    await audit(req, { action: 'login', entity: 'user', entityId: user.id, details: { mfa: usedRecovery ? 'recovery_code' : 'totp' } });
    res.json({ ok: true, recoveryCodesLeft: usedRecovery ? user.mfaRecoveryHashes.length - 1 : undefined });
  }),
);

// ── Two-factor setup (for the signed-in user) ──
authRouter.post(
  '/mfa/setup',
  requireAuth,
  ah(async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (user.mfaEnabledAt) throw new HttpError(400, 'mfa_already_enabled');
    const secret = generateSecret();
    await prisma.user.update({ where: { id: user.id }, data: { mfaSecretEncrypted: encryptText(secret) } });
    const { clinicName } = await getClinicSettings();
    res.json({ secret, otpauthUrl: otpauthUrl(secret, user.email, clinicName) });
  }),
);

authRouter.post(
  '/mfa/enable',
  requireAuth,
  ah(async (req, res) => {
    const { code } = mfaCodeSchema.parse(req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!user.mfaSecretEncrypted || user.mfaEnabledAt) throw new HttpError(400, 'mfa_setup_not_started');
    if (!verifyTotp(decryptText(user.mfaSecretEncrypted), code)) throw new HttpError(400, 'invalid_mfa_code');
    const codes = generateRecoveryCodes();
    await prisma.user.update({
      where: { id: user.id },
      data: { mfaEnabledAt: new Date(), mfaRecoveryHashes: await Promise.all(codes.map((c) => argon2.hash(c, { type: argon2.argon2id }))) },
    });
    await audit(req, { action: 'mfa_enabled', entity: 'user', entityId: user.id });
    res.json({ recoveryCodes: codes });
  }),
);

authRouter.post(
  '/mfa/disable',
  requireAuth,
  ah(async (req, res) => {
    const { code } = mfaCodeSchema.parse(req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!user.mfaEnabledAt || !user.mfaSecretEncrypted) throw new HttpError(400, 'mfa_not_enabled');
    if (!verifyTotp(decryptText(user.mfaSecretEncrypted), code)) throw new HttpError(400, 'invalid_mfa_code');
    await prisma.user.update({ where: { id: user.id }, data: { mfaEnabledAt: null, mfaSecretEncrypted: null, mfaRecoveryHashes: [] } });
    await audit(req, { action: 'mfa_disabled', entity: 'user', entityId: user.id });
    res.json({ ok: true });
  }),
);

// No requireAuth: logging out must always clear the cookie, even when the session already expired.
authRouter.post(
  '/logout',
  ah(async (req, res) => {
    const token = req.cookies?.[SESSION_COOKIE];
    const user = token ? await resolveSession(token) : null;
    if (user) {
      req.user = user;
      await revokeSession(user.sessionId);
      closeSessionStreams(user.sessionId);
      await audit(req, { action: 'logout', entity: 'user', entityId: user.id });
    }
    res.clearCookie(SESSION_COOKIE, cookieOpts());
    res.json({ ok: true });
  }),
);

authRouter.get('/me', requireAuth, ah(async (req, res) => {
  const [u, sec] = await Promise.all([
    prisma.user.findUniqueOrThrow({ where: { id: req.user!.id }, select: { mfaEnabledAt: true, calendarTokenHash: true } }),
    getSecuritySettings(),
  ]);
  res.json({ ...me(req.user), mfaEnabled: !!u.mfaEnabledAt, mfaRequired: sec.requireMfa, hasCalendarFeed: !!u.calendarTokenHash });
}));

authRouter.patch(
  '/me',
  requireAuth,
  ah(async (req, res) => {
    const { interfaceLanguage } = z.object({ interfaceLanguage: z.enum(LANGUAGES) }).parse(req.body);
    await prisma.user.update({ where: { id: req.user!.id }, data: { interfaceLanguage } });
    res.json({ ok: true });
  }),
);

authRouter.post(
  '/change-password',
  requireAuth,
  ah(async (req, res) => {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
    if (!(await verifyPassword(user.passwordHash, currentPassword))) throw new HttpError(400, 'invalid_current_password');
    await prisma.$transaction([
      prisma.user.update({ where: { id: user.id }, data: { passwordHash: await hashPassword(newPassword) } }),
      prisma.session.updateMany({ where: { userId: user.id, revokedAt: null, NOT: { id: req.user!.sessionId } }, data: { revokedAt: new Date() } }),
    ]);
    await audit(req, { action: 'password_changed', entity: 'user', entityId: user.id });
    res.json({ ok: true });
  }),
);
