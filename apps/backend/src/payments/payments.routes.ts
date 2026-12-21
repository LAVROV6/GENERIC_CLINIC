import { paymentSchema } from '@ivf/shared';
import { nestedCrud } from '../common/nested';
import { prisma } from '../db';

export const paymentsRouter = nestedCrud({
  path: 'payments',
  entity: 'payment_record',
  model: prisma.paymentRecord as never,
  schema: paymentSchema,
  read: 'payments:read',
  write: 'payments:write',
  orderBy: { createdAt: 'desc' },
  allowDelete: true,
  derive: (d) => (d.amountReceived === null ? { amountReceived: 0 } : {}),
});
