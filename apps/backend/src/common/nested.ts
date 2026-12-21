import { Router, type Request } from 'express';
import type { z } from 'zod';
import type { Permission } from '@ivf/shared';
import { ah, notFound } from './errors';
import { audit, changedFields } from './audit';
import { requirePermission } from '../auth/middleware';
import { prisma } from '../db';

type AnyModel = {
  findMany: (args: object) => Promise<unknown[]>;
  findFirst: (args: object) => Promise<Record<string, unknown> | null>;
  create: (args: object) => Promise<{ id: string }>;
  update: (args: object) => Promise<{ id: string }>;
  delete: (args: object) => Promise<unknown>;
};

interface NestedOpts<S extends z.AnyZodObject> {
  path: string;
  entity: string;
  model: AnyModel;
  schema: S;
  read: Permission;
  write: Permission;
  include?: object;
  orderBy?: object;
  allowDelete?: boolean;
  /** Extra data derived on create/update (e.g. confirmedAt timestamps). */
  derive?: (data: z.output<S>, before: Record<string, unknown> | null, req: Request) => Record<string, unknown> | Promise<Record<string, unknown>>;
  /** Validates that referenced rows (e.g. documents) belong to the same client. */
  validateRefs?: (clientId: string, data: Partial<z.output<S>>) => Promise<void>;
}

/**
 * CRUD for a resource that always belongs to one client: /clients/:clientId/<path>.
 * Every query is scoped by clientId, so a record can never be read or changed through another client's URL.
 */
export function nestedCrud<S extends z.AnyZodObject>(o: NestedOpts<S>) {
  const r = Router({ mergeParams: true });
  const base = `/:clientId/${o.path}`;
  const ensureClient = async (clientId: string) => {
    const c = await prisma.client.findUnique({ where: { id: clientId }, select: { id: true } });
    if (!c) throw notFound('client');
  };

  r.get(base, requirePermission(o.read), ah(async (req, res) => {
    res.json(await o.model.findMany({ where: { clientId: req.params.clientId }, include: o.include, orderBy: o.orderBy }));
  }));

  r.post(base, requirePermission(o.write), ah(async (req, res) => {
    const clientId = req.params.clientId;
    await ensureClient(clientId);
    const data = o.schema.parse(req.body);
    await o.validateRefs?.(clientId, data);
    const extra = (await o.derive?.(data, null, req)) ?? {};
    const row = await o.model.create({ data: { ...data, ...extra, clientId }, include: o.include });
    await audit(req, { action: 'create', entity: o.entity, entityId: row.id, clientId });
    res.status(201).json(row);
  }));

  r.patch(`${base}/:id`, requirePermission(o.write), ah(async (req, res) => {
    const { clientId, id } = req.params;
    const before = await o.model.findFirst({ where: { id, clientId } });
    if (!before) throw notFound(o.entity);
    const data = o.schema.partial().parse(req.body);
    await o.validateRefs?.(clientId, data);
    const extra = (await o.derive?.(data as z.output<S>, before, req)) ?? {};
    const row = await o.model.update({ where: { id }, data: { ...data, ...extra }, include: o.include });
    await audit(req, { action: 'update', entity: o.entity, entityId: id, clientId, details: { fields: changedFields(before, data) } });
    res.json(row);
  }));

  if (o.allowDelete) {
    r.delete(`${base}/:id`, requirePermission(o.write), ah(async (req, res) => {
      const { clientId, id } = req.params;
      const before = await o.model.findFirst({ where: { id, clientId } });
      if (!before) throw notFound(o.entity);
      await o.model.delete({ where: { id } });
      await audit(req, { action: 'delete', entity: o.entity, entityId: id, clientId });
      res.status(204).end();
    }));
  }
  return r;
}

/** Ensures a document id (if given) belongs to the same client. */
export async function assertDocumentOfClient(clientId: string, documentId?: string | null) {
  if (!documentId) return;
  const d = await prisma.document.findFirst({ where: { id: documentId, clientId }, select: { id: true } });
  if (!d) throw notFound('document');
}
