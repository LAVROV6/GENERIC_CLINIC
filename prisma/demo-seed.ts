/**
 * Demo data for trying the app locally: doctors, a room, and a few clients at
 * different journey stages with appointments, flights, accommodation and tasks.
 * Everything is tagged (client source "DEMO", doctor/room emails/addresses "@demo.invalid")
 * so `npm run db:seed:demo -- --reset` removes exactly this data. Never run in production.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import 'dotenv/config';
import { PrismaClient } from '../apps/backend/src/generated/prisma/client.ts';
import { normalizeEmail, normalizeName, normalizePhoneDigits } from '../packages/shared/src/index.ts';

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
const TAG = 'DEMO';
const DEMO_DOMAIN = '@demo.invalid';

const day = (n: number, hour = 9) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  d.setUTCHours(hour, 0, 0, 0);
  return d;
};

async function reset() {
  const { count } = await prisma.client.deleteMany({ where: { source: TAG } }); // cascades to their records
  await prisma.doctor.deleteMany({ where: { email: { endsWith: DEMO_DOMAIN } } });
  await prisma.clinicLocation.deleteMany({ where: { address: { endsWith: DEMO_DOMAIN } } });
  console.log(`✔ Removed ${count} demo clients and the demo doctors/room.`);
}

async function nextReference() {
  const year = new Date().getUTCFullYear();
  const last = await prisma.client.findFirst({
    where: { reference: { startsWith: `IVF-${year}-` } }, orderBy: { reference: 'desc' }, select: { reference: true },
  });
  const n = last ? parseInt(last.reference.split('-')[2], 10) + 1 : 1;
  return `IVF-${year}-${String(n).padStart(4, '0')}`;
}

async function main() {
  if (process.argv.includes('--reset')) return reset();
  if (await prisma.client.count({ where: { source: TAG } })) {
    console.log('Demo data already loaded. Run with --reset first to reload it.');
    return;
  }

  const country = async (iso2: string) => (await prisma.country.findUniqueOrThrow({ where: { iso2 } })).id;
  const treatments = await prisma.treatmentType.findMany({ where: { isActive: true }, orderBy: { code: 'asc' } });
  if (!treatments.length) throw new Error('No treatment types: run `npm run db:seed` first.');
  const coordinator = await prisma.user.findFirst({ orderBy: { createdAt: 'asc' } });

  const drA = await prisma.doctor.create({ data: { name: 'Dr Elena Georgiou', specialty: 'Reproductive medicine', email: `georgiou${DEMO_DOMAIN}` } });
  const drB = await prisma.doctor.create({ data: { name: 'Dr Karim Haddad', specialty: 'Embryology', email: `haddad${DEMO_DOMAIN}` } });
  const room = await prisma.clinicLocation.create({ data: { name: 'Salle de consultation 1', address: `Nicosia${DEMO_DOMAIN}` } });

  const people = [
    { firstName: 'Camille', lastName: 'Martin', gender: 'FEMALE', nat: 'FR', lang: 'fr', email: 'camille.martin@example.com', phone: '+33612345678', status: 'ACTIVE', stage: 'TRAVEL_READY', dob: '1988-04-12', apptDay: 5, apptStatus: 'CONFIRMED', flight: 'CONFIRMED', hotel: 'CONFIRMED' },
    { firstName: 'Fatima', lastName: 'El Amrani', gender: 'FEMALE', nat: 'MA', lang: 'ar', email: 'fatima.elamrani@example.com', phone: '+212612345678', status: 'ACTIVE', stage: 'APPOINTMENT_CONFIRMED', dob: '1990-09-03', apptDay: 9, apptStatus: 'CONFIRMED', flight: 'BOOKING_PENDING', hotel: 'PENDING' },
    { firstName: 'Layla', lastName: 'Haddad', gender: 'FEMALE', nat: 'LB', lang: 'ar', email: 'layla.haddad@example.com', phone: '+96171123456', status: 'ACTIVE', stage: 'APPOINTMENT_REQUESTED', dob: '1986-01-22', apptDay: 14, apptStatus: 'REQUESTED', flight: null, hotel: null },
    { firstName: 'Sophie', lastName: 'Dubois', gender: 'FEMALE', nat: 'BE', lang: 'fr', email: 'sophie.dubois@example.com', phone: '+32470123456', status: 'ENQUIRY', stage: 'NEW_ENQUIRY', dob: '1992-06-30', apptDay: null, apptStatus: null, flight: null, hotel: null },
    { firstName: 'Emily', lastName: 'Clarke', gender: 'FEMALE', nat: 'GB', lang: 'en', email: 'emily.clarke@example.com', phone: '+447700900123', status: 'ACTIVE', stage: 'IN_TREATMENT', dob: '1985-11-08', apptDay: 1, apptStatus: 'CONFIRMED', flight: 'CONFIRMED', hotel: 'CONFIRMED' },
    { firstName: 'Nadia', lastName: 'Benali', gender: 'FEMALE', nat: 'DZ', lang: 'fr', email: 'nadia.benali@example.com', phone: '+213551234567', status: 'COMPLETED', stage: 'FOLLOW_UP', dob: '1983-03-15', apptDay: -20, apptStatus: 'COMPLETED', flight: 'CONFIRMED', hotel: 'CONFIRMED' },
  ] as const;

  for (const [i, p] of people.entries()) {
    const nationalityId = await country(p.nat);
    const client = await prisma.client.create({
      data: {
        reference: await nextReference(),
        firstName: p.firstName, lastName: p.lastName, gender: p.gender, dateOfBirth: new Date(p.dob),
        nationalityId, residenceCountryId: nationalityId, preferredLanguage: p.lang,
        email: p.email, phone: p.phone, whatsapp: p.phone,
        status: p.status, journeyStage: p.stage, source: TAG,
        assignedCoordinatorId: coordinator?.id,
        firstNameNorm: normalizeName(p.firstName), lastNameNorm: normalizeName(p.lastName),
        emailNorm: normalizeEmail(p.email), phoneNorm: normalizePhoneDigits(p.phone),
      },
    });
    const treatment = treatments[i % treatments.length];
    await prisma.clientTreatment.create({
      data: { clientId: client.id, treatmentTypeId: treatment.id, status: p.stage === 'NEW_ENQUIRY' ? 'PLANNED' : p.status === 'COMPLETED' ? 'COMPLETED' : 'IN_PROGRESS' },
    });

    if (p.apptDay !== null) {
      const startAt = day(p.apptDay, 8 + i); // distinct hours: no doctor double-booking
      await prisma.appointment.create({
        data: {
          clientId: client.id, appointmentType: 'Consultation', treatmentTypeId: treatment.id,
          doctorId: i % 2 ? drB.id : drA.id, locationId: room.id,
          startAt, endAt: new Date(startAt.getTime() + 60 * 60_000), durationMinutes: 60,
          status: p.apptStatus, confirmedAt: p.apptStatus === 'CONFIRMED' || p.apptStatus === 'COMPLETED' ? new Date() : null,
        },
      });
    }
    if (p.flight && p.apptDay !== null) {
      await prisma.flightBooking.createMany({
        data: [
          { clientId: client.id, direction: 'OUTBOUND', airline: 'Aegean Airlines', flightNumber: `A3 ${600 + i}`, departureAirport: 'CDG', arrivalAirport: 'LCA', departureCountryId: nationalityId, departureAt: day(p.apptDay - 2, 7), arrivalAt: day(p.apptDay - 2, 11), status: p.flight, bookingReference: p.flight === 'CONFIRMED' ? `DEM${100 + i}` : null },
          { clientId: client.id, direction: 'RETURN', airline: 'Aegean Airlines', flightNumber: `A3 ${700 + i}`, departureAirport: 'LCA', arrivalAirport: 'CDG', departureAt: day(p.apptDay + 7, 13), arrivalAt: day(p.apptDay + 7, 17), status: p.flight },
        ],
      });
    }
    if (p.hotel && p.apptDay !== null) {
      await prisma.accommodation.create({
        data: { clientId: client.id, name: 'Hilton Nicosia', address: 'Achaion 1, Nicosia', checkIn: day(p.apptDay - 2), checkOut: day(p.apptDay + 7), status: p.hotel },
      });
    }
    if (p.status !== 'COMPLETED') {
      await prisma.task.create({
        data: { clientId: client.id, title: `Relancer ${p.firstName} ${p.lastName}`, dueDate: day(i - 1), priority: i === 0 ? 'HIGH' : 'MEDIUM', assignedToId: coordinator?.id, createdById: coordinator?.id },
      });
    }
  }
  console.log(`✔ Demo data loaded: ${people.length} clients, 2 doctors, 1 room. Remove with: npm run db:seed:demo -- --reset`);
}

main().finally(() => prisma.$disconnect());
