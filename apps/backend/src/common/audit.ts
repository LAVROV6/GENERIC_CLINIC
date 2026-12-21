import type { Request } from 'express';
import { prisma, type Prisma, type Tx } from '../db';

export interface AuditInput {
  action: string;
  entity: string;
  entityId?: string | null;
  clientId?: string | null;
  details?: Record<string, unknown>;
}

/** Writes an audit entry. Never stores document contents or clinical note bodies. */
export async function audit(req: Request | null, input: AuditInput, tx?: Tx) {
  const db = tx ?? prisma;
  await db.auditLog.create({
    data: {
      userId: req?.user?.id ?? null,
      action: input.action,
      entity: input.entity,
      entityId: input.entityId ?? null,
      clientId: input.clientId ?? null,
      ip: req?.ip ?? null,
      userAgent: req?.get?.('user-agent')?.slice(0, 300) ?? null,
      details: (input.details as Prisma.InputJsonValue) ?? undefined,
    },
  });
}

/** Returns the keys whose value changed — used to record what was edited, not the values. */
export function changedFields(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  return Object.keys(after).filter((k) => {
    const a = before[k];
    const b = after[k];
    if (a instanceof Date || b instanceof Date) return String(a && new Date(a as Date).getTime()) !== String(b && new Date(b as Date).getTime());
    return JSON.stringify(a ?? null) !== JSON.stringify(b ?? null);
  });
}
