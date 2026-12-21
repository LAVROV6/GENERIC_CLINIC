import { Router } from 'express';
import { accommodationSchema, flightSchema, transferSchema, LANGUAGES, clinicDate } from '@ivf/shared';
import { z } from 'zod';
import { audit } from '../common/audit';
import { driverSheet, driverSheetPdf, driverSheetText } from './driver-sheet.service';
import { assertDocumentOfClient, nestedCrud } from '../common/nested';
import { ah } from '../common/errors';
import { prisma, type Prisma } from '../db';
import { requirePermission } from '../auth/middleware';

const confirmedAtFor = (status?: string, before?: Record<string, unknown> | null) =>
  status === undefined ? {} : status === 'CONFIRMED' ? (before?.status === 'CONFIRMED' ? {} : { confirmedAt: new Date() }) : { confirmedAt: null };

export const flightsRouter = nestedCrud({
  path: 'flights',
  entity: 'flight_booking',
  model: prisma.flightBooking as never,
  schema: flightSchema,
  read: 'travel:read',
  write: 'travel:write',
  include: { departureCountry: true },
  orderBy: [{ direction: 'asc' }, { departureAt: 'asc' }],
  allowDelete: true,
  validateRefs: (clientId, d) => assertDocumentOfClient(clientId, d.ticketDocumentId),
  derive: (d, before) => confirmedAtFor(d.status, before),
});

export const accommodationRouter = nestedCrud({
  path: 'accommodation',
  entity: 'accommodation',
  model: prisma.accommodation as never,
  schema: accommodationSchema,
  read: 'travel:read',
  write: 'travel:write',
  orderBy: { checkIn: 'asc' },
  allowDelete: true,
  validateRefs: (clientId, d) => assertDocumentOfClient(clientId, d.documentId),
});

export const transfersRouter = nestedCrud({
  path: 'transfers',
  entity: 'airport_transfer',
  model: prisma.airportTransfer as never,
  schema: transferSchema,
  read: 'travel:read',
  write: 'travel:write',
  orderBy: { pickupAt: 'asc' },
  allowDelete: true,
});

const clientSel = { select: { id: true, reference: true, firstName: true, lastName: true, phone: true, whatsapp: true, preferredLanguage: true } };

/** Flights & Travel page: clinic-wide lists with simple filters. */
export const travelRouter = Router();
travelRouter.get('/flights', requirePermission('travel:read'), ah(async (req, res) => {
  const { status, from, to, direction } = req.query as Record<string, string | undefined>;
  const where: Prisma.FlightBookingWhereInput = { client: { archivedAt: null } };
  if (status) where.status = status as never;
  if (direction) where.direction = direction as never;
  if (from || to) {
    const range = { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) };
    where.OR = [{ arrivalAt: range }, { departureAt: range }];
  }
  res.json(await prisma.flightBooking.findMany({ where, include: { client: clientSel, departureCountry: true }, orderBy: { departureAt: 'asc' }, take: 1000 }));
}));
travelRouter.get('/accommodation', requirePermission('travel:read'), ah(async (_req, res) => {
  res.json(await prisma.accommodation.findMany({ where: { client: { archivedAt: null } }, include: { client: clientSel }, orderBy: { checkIn: 'asc' }, take: 1000 }));
}));
travelRouter.get('/transfers', requirePermission('travel:read'), ah(async (_req, res) => {
  res.json(await prisma.airportTransfer.findMany({ where: { client: { archivedAt: null } }, include: { client: clientSel }, orderBy: { pickupAt: 'asc' }, take: 1000 }));
}));

const driverQuery = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).default(() => clinicDate(new Date(Date.now() + 86_400_000))),
  language: z.enum(LANGUAGES).default('fr'),
});
/** Tomorrow's pickups by default (clinic time). JSON includes a WhatsApp-ready text. */
travelRouter.get('/driver-sheet', requirePermission('travel:read'), ah(async (req, res) => {
  const q = driverQuery.parse(req.query);
  const sheet = await driverSheet(q.date);
  res.json({ ...sheet, text: driverSheetText(sheet, q.language) });
}));
travelRouter.get('/driver-sheet.pdf', requirePermission('travel:read'), ah(async (req, res) => {
  const q = driverQuery.parse(req.query);
  const pdf = await driverSheetPdf(q.date, q.language);
  await audit(req, { action: 'export_driver_sheet', entity: 'airport_transfer', details: { date: q.date } });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Disposition', `${req.query.inline === '1' ? 'inline' : 'attachment'}; filename="driver-sheet_${q.date}.pdf"`);
  res.end(pdf);
}));
