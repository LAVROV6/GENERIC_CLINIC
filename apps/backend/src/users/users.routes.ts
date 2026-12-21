import { Router } from 'express';
import { userCreateSchema, userUpdateSchema } from '@ivf/shared';
import { ah, conflict, HttpError } from '../common/errors';
import { audit } from '../common/audit';
import { prisma } from '../db';
import { hashPassword } from '../auth/auth.service';
import { requirePermission } from '../auth/middleware';

export const usersRouter = Router();

const select = {
  id: true, email: true, name: true, isActive: true, interfaceLanguage: true, lastLoginAt: true, createdAt: true, mfaEnabledAt: true,
  roles: { select: { role: { select: { key: true } } } },
} as const;
const shape = (u: { roles: { role: { key: string } }[] } & Record<string, unknown>) => ({ ...u, roles: u.roles.map((r) => r.role.key) });

/** Lightweight list of active staff — used for assignment dropdowns. */
usersRouter.get(
  '/staff',
  ah(async (_req, res) => {
    const users = await prisma.user.findMany({ where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
    res.json(users);
  }),
);

usersRouter.get(
  '/',
  requirePermission('users:manage'),
  ah(async (_req, res) => {
    const users = await prisma.user.findMany({ select, orderBy: { name: 'asc' } });
    res.json(users.map(shape));
  }),
);

usersRouter.post(
  '/',
  requirePermission('users:manage'),
  ah(async (req, res) => {
    const data = userCreateSchema.parse(req.body);
    if (await prisma.user.findUnique({ where: { email: data.email } })) throw conflict('email_in_use');
    const roles = await prisma.role.findMany({ where: { key: { in: data.roles } } });
    const user = await prisma.user.create({
      data: {
        email: data.email,
        name: data.name,
        interfaceLanguage: data.interfaceLanguage,
        passwordHash: await hashPassword(data.password),
        roles: { create: roles.map((r) => ({ roleId: r.id })) },
        notificationPreference: { create: {} },
      },
      select,
    });
    await audit(req, { action: 'create', entity: 'user', entityId: user.id, details: { roles: data.roles } });
    res.status(201).json(shape(user));
  }),
);

usersRouter.patch(
  '/:id',
  requirePermission('users:manage'),
  ah(async (req, res) => {
    const data = userUpdateSchema.parse(req.body);
    const id = req.params.id;
    if (id === req.user!.id && (data.isActive === false || (data.roles && !data.roles.includes('admin')))) {
      throw new HttpError(400, 'cannot_demote_self');
    }
    const user = await prisma.$transaction(async (tx) => {
      if (data.roles) {
        const roles = await tx.role.findMany({ where: { key: { in: data.roles } } });
        await tx.userRole.deleteMany({ where: { userId: id } });
        await tx.userRole.createMany({ data: roles.map((r) => ({ userId: id, roleId: r.id })) });
      }
      const updated = await tx.user.update({
        where: { id },
        data: {
          name: data.name,
          isActive: data.isActive,
          interfaceLanguage: data.interfaceLanguage,
          ...(data.password ? { passwordHash: await hashPassword(data.password), failedLogins: 0, lockedUntil: null } : {}),
        },
        select,
      });
      if (data.isActive === false || data.password) {
        await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      }
      return updated;
    });
    await audit(req, {
      action: 'update', entity: 'user', entityId: id,
      details: { fields: Object.keys(data).map((k) => (k === 'password' ? 'password(reset)' : k)) },
    });
    res.json(shape(user));
  }),
);

/** Admin reset when a user loses their phone (they must set up 2FA again). */
usersRouter.post(
  '/:id/reset-mfa',
  requirePermission('users:manage'),
  ah(async (req, res) => {
    await prisma.user.update({ where: { id: req.params.id }, data: { mfaEnabledAt: null, mfaSecretEncrypted: null, mfaRecoveryHashes: [] } });
    await prisma.session.updateMany({ where: { userId: req.params.id, revokedAt: null }, data: { revokedAt: new Date() } });
    await audit(req, { action: 'mfa_reset', entity: 'user', entityId: req.params.id });
    res.json({ ok: true });
  }),
);
