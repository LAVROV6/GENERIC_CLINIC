import { Router } from 'express';
import { z } from 'zod';
import { ah } from '../common/errors';
import { prisma, type Prisma } from '../db';
import { requirePermission } from '../auth/middleware';

export const auditRouter = Router();
auditRouter.get('/', requirePermission('audit:read'), ah(async (req, res) => {
  const q = z.object({
    entity: z.string().max(60).optional(),
    clientId: z.string().uuid().optional(),
    userId: z.string().uuid().optional(),
    action: z.string().max(60).optional(),
    page: z.coerce.number().int().min(1).default(1),
  }).parse(req.query);
  const where: Prisma.AuditLogWhereInput = {};
  if (q.entity) where.entity = q.entity;
  if (q.clientId) where.clientId = q.clientId;
  if (q.userId) where.userId = q.userId;
  if (q.action) where.action = q.action;
  const [total, items] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, include: { user: { select: { id: true, name: true, email: true } } }, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * 100, take: 100 }),
  ]);
  res.json({ total, items });
}));
