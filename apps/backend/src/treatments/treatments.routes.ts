import { Router } from 'express';
import { clientTreatmentSchema } from '@ivf/shared';
import { nestedCrud } from '../common/nested';
import { ah } from '../common/errors';
import { prisma } from '../db';
import { requirePermission } from '../auth/middleware';

export const clientTreatmentsRouter = nestedCrud({
  path: 'treatments',
  entity: 'client_treatment',
  model: prisma.clientTreatment as never,
  schema: clientTreatmentSchema,
  read: 'clients:read',
  write: 'clients:write',
  include: { treatmentType: true },
  orderBy: { createdAt: 'desc' },
  allowDelete: true,
  derive: async (data, before, req) => {
    // Selecting a treatment moves an early-stage client to "Treatment selected".
    if (!before && req.params.clientId) {
      await prisma.client.updateMany({
        where: { id: req.params.clientId, journeyStage: { in: ['NEW_ENQUIRY', 'REGISTERED'] } },
        data: { journeyStage: 'TREATMENT_SELECTED', status: 'ACTIVE' },
      });
    }
    void data;
    return {};
  },
});

/** All client treatments across the clinic (Treatments page). */
export const treatmentsRouter = Router();
treatmentsRouter.get('/', requirePermission('clients:read'), ah(async (req, res) => {
  const { treatmentTypeId, status } = req.query as Record<string, string | undefined>;
  res.json(await prisma.clientTreatment.findMany({
    where: {
      client: { archivedAt: null },
      ...(treatmentTypeId ? { treatmentTypeId } : {}),
      ...(status ? { status: status as never } : {}),
    },
    include: { treatmentType: true, client: { select: { id: true, reference: true, firstName: true, lastName: true, preferredLanguage: true } } },
    orderBy: [{ plannedDate: 'asc' }, { createdAt: 'desc' }],
    take: 500,
  }));
}));
