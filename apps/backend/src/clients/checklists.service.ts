import { pathwayChecklistsSchema, type PathwayChecklists, type TreatmentPathway } from '@ivf/shared';
import { prisma, type Tx } from '../db';
import { getSetting } from '../settings/settings.service';

/** Default task lists for the two care pathways (editable in Settings). */
export const DEFAULT_CHECKLISTS: PathwayChecklists = {
  COORDINATED: [
    { key: 'home_tests', title: 'Recevoir les résultats des examens réalisés dans le pays d’origine', daysBefore: 21, priority: 'HIGH' },
    { key: 'home_scan', title: 'Recevoir l’échographie de contrôle réalisée dans le pays d’origine', daysBefore: 7, priority: 'HIGH' },
    { key: 'passport', title: 'Recevoir la copie du passeport', daysBefore: 21, priority: 'MEDIUM' },
    { key: 'flight', title: 'Réserver le vol (séjour d’environ 1 semaine)', daysBefore: 21, priority: 'MEDIUM' },
    { key: 'hotel', title: 'Réserver l’hébergement (environ 7 nuits)', daysBefore: 14, priority: 'MEDIUM' },
    { key: 'transfer', title: 'Organiser le transfert aéroport (ECN ou LCA)', daysBefore: 7, priority: 'MEDIUM' },
  ],
  IMMERSIVE: [
    { key: 'passport', title: 'Recevoir la copie du passeport', daysBefore: 30, priority: 'MEDIUM' },
    { key: 'flight', title: 'Réserver le vol (séjour d’environ 3 semaines)', daysBefore: 30, priority: 'MEDIUM' },
    { key: 'hotel', title: 'Réserver l’hébergement (environ 21 nuits, tarif long séjour)', daysBefore: 21, priority: 'HIGH' },
    { key: 'transfer', title: 'Organiser le transfert aéroport (ECN ou LCA)', daysBefore: 7, priority: 'MEDIUM' },
    { key: 'arrival_tests', title: 'Planifier l’échographie et les examens à l’arrivée', daysBefore: 7, priority: 'HIGH' },
    { key: 'stay_tips', title: 'Envoyer les conseils de séjour (activités locales)', daysBefore: 3, priority: 'LOW' },
  ],
};

export async function getChecklists(): Promise<PathwayChecklists> {
  const v = await getSetting('pathwayChecklists', DEFAULT_CHECKLISTS);
  const parsed = pathwayChecklistsSchema.safeParse(v);
  return parsed.success ? parsed.data : DEFAULT_CHECKLISTS;
}

/**
 * Creates the pathway's checklist tasks for a client. Idempotent: each item has a sourceKey
 * (e.g. "IMMERSIVE:hotel"), so re-applying never duplicates tasks or reopens completed ones.
 * Due dates count back from the client's first upcoming appointment, when there is one.
 */
export async function applyPathwayChecklist(db: Tx | typeof prisma, clientId: string, pathway: TreatmentPathway, userId?: string) {
  const items = (await getChecklists())[pathway];
  const first = await db.appointment.findFirst({
    where: { clientId, status: { notIn: ['CANCELLED', 'NO_SHOW'] }, startAt: { gte: new Date() } },
    orderBy: { startAt: 'asc' },
    select: { startAt: true },
  });
  const res = await db.task.createMany({
    data: items.map((i) => ({
      clientId,
      title: i.title,
      priority: i.priority,
      sourceKey: `${pathway}:${i.key}`,
      dueDate: first && i.daysBefore != null ? new Date(first.startAt.getTime() - i.daysBefore * 86_400_000) : null,
      assignedToId: userId ?? null,
      createdById: userId ?? null,
    })),
    skipDuplicates: true,
  });
  return res.count;
}

/** When an appointment is first booked, give checklist tasks without a due date one. */
export async function scheduleChecklistDueDates(db: Tx | typeof prisma, clientId: string, firstAppointment: Date) {
  const client = await db.client.findUnique({ where: { id: clientId }, select: { treatmentPathway: true } });
  if (!client?.treatmentPathway) return;
  const items = (await getChecklists())[client.treatmentPathway];
  for (const i of items) {
    if (i.daysBefore == null) continue;
    await db.task.updateMany({
      where: { clientId, sourceKey: `${client.treatmentPathway}:${i.key}`, dueDate: null, status: 'OPEN' },
      data: { dueDate: new Date(firstAppointment.getTime() - i.daysBefore * 86_400_000) },
    });
  }
}
