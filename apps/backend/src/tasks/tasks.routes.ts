import { Router } from 'express';
import { TASK_STATUSES, taskSchema, taskUpdateSchema } from '@ivf/shared';
import { z } from 'zod';
import { ah, notFound } from '../common/errors';
import { audit } from '../common/audit';
import { prisma, type Prisma } from '../db';
import { requirePermission } from '../auth/middleware';
import { computePendingActions } from './pending.service';

export const tasksRouter = Router();
const include = {
  client: { select: { id: true, reference: true, firstName: true, lastName: true } },
  assignedTo: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
} satisfies Prisma.TaskInclude;

tasksRouter.get('/pending-actions', requirePermission('tasks:read'), ah(async (req, res) => {
  const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : undefined;
  res.json(await computePendingActions({ clientId }));
}));

const listQuery = z.object({
  status: z.enum(TASK_STATUSES).optional(),
  overdue: z.enum(['true']).optional(),
  assignedToId: z.string().uuid().optional(),
  clientId: z.string().uuid().optional(),
  mine: z.enum(['true']).optional(),
});

tasksRouter.get('/', requirePermission('tasks:read'), ah(async (req, res) => {
  const q = listQuery.parse(req.query);
  const where: Prisma.TaskWhereInput = {};
  if (q.status) where.status = q.status;
  if (q.overdue) Object.assign(where, { status: 'OPEN', dueDate: { lt: new Date() } });
  if (q.assignedToId) where.assignedToId = q.assignedToId;
  if (q.mine) where.assignedToId = req.user!.id;
  if (q.clientId) where.clientId = q.clientId;
  res.json(await prisma.task.findMany({ where, include, orderBy: [{ status: 'asc' }, { dueDate: { sort: 'asc', nulls: 'last' } }, { priority: 'desc' }], take: 1000 }));
}));

tasksRouter.post('/', requirePermission('tasks:write'), ah(async (req, res) => {
  const d = taskSchema.parse(req.body);
  if (d.clientId && !(await prisma.client.findUnique({ where: { id: d.clientId }, select: { id: true } }))) throw notFound('client');
  const t = await prisma.task.create({ data: { ...d, createdById: req.user!.id, assignedToId: d.assignedToId ?? req.user!.id }, include });
  await audit(req, { action: 'create', entity: 'task', entityId: t.id, clientId: t.clientId });
  res.status(201).json(t);
}));

tasksRouter.patch('/:id', requirePermission('tasks:write'), ah(async (req, res) => {
  const d = taskUpdateSchema.parse(req.body);
  const before = await prisma.task.findUnique({ where: { id: req.params.id } });
  if (!before) throw notFound('task');
  const completedAt = d.status === undefined ? undefined : d.status === 'DONE' ? before.completedAt ?? new Date() : null;
  const t = await prisma.task.update({ where: { id: before.id }, data: { ...d, completedAt }, include });
  await audit(req, { action: 'update', entity: 'task', entityId: t.id, clientId: t.clientId, details: { fields: Object.keys(d) } });
  res.json(t);
}));
