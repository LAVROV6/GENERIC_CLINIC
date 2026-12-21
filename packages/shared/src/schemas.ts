import { z } from 'zod';
import {
  APPOINTMENT_STATUSES,
  ARRANGEMENT_STATUSES,
  CLIENT_STATUSES,
  COMMUNICATION_CHANNELS,
  DOCUMENT_CATEGORIES,
  DOCUMENT_STATUSES,
  FLIGHT_DIRECTIONS,
  FLIGHT_STATUSES,
  GENDERS,
  JOURNEY_STAGES,
  LANGUAGES,
  MESSAGE_CATEGORIES,
  PAYMENT_STATUSES,
  ROLE_KEYS,
  TASK_PRIORITIES,
  TASK_STATUSES,
  TRANSFER_TYPES,
  TREATMENT_PATHWAYS,
  TREATMENT_STATUSES,
  QUOTE_KINDS,
  QUOTE_STATUSES,
  SCAN_KINDS,
} from './enums.js';
import { isValidPhone } from './phone.js';

// ── Helpers ───────────────────────────────────────────────────────────
/** Optional text: trims, turns "" into null. */
export const optText = (max = 500) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? null : v))
    .nullable()
    .optional();

const reqText = (max = 200) => z.string().trim().min(1).max(max);

/** Optional date/time: accepts ISO strings or Date, "" → null. */
export const optDate = z
  .union([z.literal('').transform(() => null), z.null(), z.coerce.date()])
  .optional();

const uuid = z.string().uuid();
const optUuid = z
  .union([z.literal('').transform(() => null), z.null(), z.string().uuid()])
  .optional();

const optPhone = z
  .string()
  .trim()
  .max(40)
  .transform((v) => (v === '' ? null : v))
  .nullable()
  .optional()
  .refine((v) => v == null || isValidPhone(v), { message: 'invalid_phone' });

const optEmail = z
  .string()
  .trim()
  .max(200)
  .transform((v) => (v === '' ? null : v.toLowerCase()))
  .nullable()
  .optional()
  .refine((v) => v == null || z.string().email().safeParse(v).success, { message: 'invalid_email' });

const money = z
  .union([z.literal('').transform(() => null), z.null(), z.coerce.number().min(0).max(10_000_000)])
  .optional();

// ── Auth & users ─────────────────────────────────────────────────────
export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1).max(200),
});

export const passwordSchema = z
  .string()
  .min(12, 'password_too_short')
  .max(200)
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), 'password_too_weak');

export const userCreateSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  name: reqText(120),
  password: passwordSchema,
  roles: z.array(z.enum(ROLE_KEYS)).min(1),
  interfaceLanguage: z.enum(LANGUAGES).default('fr'),
});
export const userUpdateSchema = z.object({
  name: reqText(120).optional(),
  roles: z.array(z.enum(ROLE_KEYS)).min(1).optional(),
  isActive: z.boolean().optional(),
  interfaceLanguage: z.enum(LANGUAGES).optional(),
  password: passwordSchema.optional(),
});
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: passwordSchema,
});

// ── Clients ──────────────────────────────────────────────────────────
export const clientBaseSchema = z.object({
  firstName: reqText(100),
  lastName: reqText(100),
  dateOfBirth: optDate,
  gender: z.enum(GENDERS).nullable().optional(),
  nationalityId: optUuid,
  residenceCountryId: optUuid,
  city: optText(120),
  preferredLanguage: z.enum(LANGUAGES).default('fr'),
  email: optEmail,
  phone: optPhone,
  whatsapp: optPhone,
  emergencyContactName: optText(150),
  emergencyContactPhone: optPhone,
  assignedCoordinatorId: optUuid,
  source: optText(150),
  adminNotes: optText(5000),
  status: z.enum(CLIENT_STATUSES).default('ENQUIRY'),
  accommodationRequired: z.boolean().default(true),
  transferRequired: z.boolean().default(true),
  needsFollowUp: z.boolean().default(false),
  treatmentPathway: z.union([z.literal('').transform(() => null), z.null(), z.enum(TREATMENT_PATHWAYS)]).optional(),
  consentAutoMessages: z.boolean().default(false),
});
export const clientCreateSchema = clientBaseSchema.extend({
  /** Set true to save even though possible duplicates were found. */
  confirmDuplicate: z.boolean().optional(),
});
export const clientUpdateSchema = clientBaseSchema.partial();
export type ClientInput = z.infer<typeof clientCreateSchema>;

export const journeyUpdateSchema = z.object({
  stage: z.enum(JOURNEY_STAGES),
  note: optText(1000),
});

export const clinicalNoteSchema = z.object({ body: reqText(10000) });

// ── Treatments ───────────────────────────────────────────────────────
export const treatmentTypeSchema = z.object({
  code: z.string().trim().min(2).max(40).regex(/^[A-Z0-9_]+$/),
  nameFr: reqText(120),
  nameEn: reqText(120),
  nameAr: reqText(120),
  isActive: z.boolean().default(true),
  sortOrder: z.coerce.number().int().min(0).max(1000).default(0),
});
export const clientTreatmentSchema = z.object({
  treatmentTypeId: uuid,
  status: z.enum(TREATMENT_STATUSES).default('PLANNED'),
  plannedDate: optDate,
  notes: optText(5000),
});

// ── Doctors & locations ──────────────────────────────────────────────
export const doctorSchema = z.object({
  name: reqText(150),
  specialty: optText(150),
  email: optEmail,
  phone: optPhone,
  isActive: z.boolean().default(true),
});
export const locationSchema = z.object({
  name: reqText(150),
  address: optText(300),
  isExclusive: z.boolean().default(false),
  isActive: z.boolean().default(true),
});

// ── Appointments ─────────────────────────────────────────────────────
export const appointmentCreateSchema = z.object({
  clientId: uuid,
  appointmentType: reqText(120),
  treatmentTypeId: optUuid,
  doctorId: optUuid,
  locationId: optUuid,
  startAt: z.coerce.date(),
  durationMinutes: z.coerce.number().int().min(5).max(12 * 60).default(30),
  status: z.enum(['REQUESTED', 'PENDING_CONFIRMATION']).default('REQUESTED'),
  notes: optText(5000),
});
export const appointmentUpdateSchema = z.object({
  appointmentType: reqText(120).optional(),
  treatmentTypeId: optUuid,
  doctorId: optUuid,
  locationId: optUuid,
  notes: optText(5000),
});
export const appointmentRescheduleSchema = z.object({
  startAt: z.coerce.date(),
  durationMinutes: z.coerce.number().int().min(5).max(12 * 60).optional(),
  note: optText(1000),
});
export const appointmentStatusSchema = z.object({
  status: z.enum(APPOINTMENT_STATUSES),
  note: optText(1000),
});

// ── Travel ───────────────────────────────────────────────────────────
export const flightSchema = z.object({
  direction: z.enum(FLIGHT_DIRECTIONS).default('OUTBOUND'),
  airline: optText(100),
  flightNumber: optText(20),
  departureAirport: optText(100),
  arrivalAirport: optText(100),
  departureCountryId: optUuid,
  departureAt: optDate,
  arrivalAt: optDate,
  bookingReference: optText(60),
  status: z.enum(FLIGHT_STATUSES).default('NOT_BOOKED'),
  ticketDocumentId: optUuid,
  notes: optText(2000),
});
export const accommodationSchema = z.object({
  name: reqText(200),
  address: optText(300),
  checkIn: optDate,
  checkOut: optDate,
  bookingReference: optText(60),
  status: z.enum(ARRANGEMENT_STATUSES).default('PENDING'),
  documentId: optUuid,
  notes: optText(2000),
});
export const transferSchema = z.object({
  type: z.enum(TRANSFER_TYPES).default('ARRIVAL'),
  pickupAt: optDate,
  pickupLocation: optText(200),
  destination: optText(200),
  provider: optText(200),
  dropOffArrangement: optText(500),
  status: z.enum(ARRANGEMENT_STATUSES).default('PENDING'),
  notes: optText(2000),
});

// ── Documents ────────────────────────────────────────────────────────
export const documentMetaSchema = z.object({
  category: z.enum(DOCUMENT_CATEGORIES),
  notes: optText(1000),
  isConfidential: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .default(false),
});
export const documentUpdateSchema = z.object({
  category: z.enum(DOCUMENT_CATEGORIES).optional(),
  status: z.enum(DOCUMENT_STATUSES).optional(),
  notes: optText(1000),
});

// ── Passport ─────────────────────────────────────────────────────────
const optIsoDate = z
  .union([z.literal('').transform(() => null), z.null(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'invalid_date')])
  .optional();
export const passportSchema = z.object({
  /** P = ordinary passport; other ICAO types (PD, PS, I…) are accepted as typed. */
  documentType: optText(4),
  passportNumber: z.string().trim().toUpperCase().min(3).max(20).regex(/^[A-Z0-9<-]+$/, 'invalid_passport_number'),
  issuingCountryId: optUuid,
  nationalityId: optUuid,
  surname: optText(100),
  givenNames: optText(150),
  sex: z.union([z.literal('').transform(() => null), z.null(), z.enum(['F', 'M', 'X'])]).optional(),
  dateOfBirth: optIsoDate,
  placeOfBirth: optText(120),
  issueDate: optIsoDate,
  expiryDate: optIsoDate,
  issuingAuthority: optText(150),
  /** The scanned passport page this was read from, if any. */
  sourceDocumentId: optUuid,
  /** True when the details were read from a machine-readable zone with valid check digits. */
  mrzVerified: z.boolean().default(false),
  notes: optText(1000),
});
export type PassportInput = z.infer<typeof passportSchema>;

// ── Scans (upload a scan → extract details → review → apply) ─────────
export const scanUploadSchema = z.object({
  kind: z.enum(SCAN_KINDS),
  clientId: optUuid,
  isConfidential: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .default(false),
});
export const scanApplySchema = z
  .object({
    /** Attach to this existing client… */
    clientId: optUuid,
    /** …or create a new client from the reviewed details. */
    newClient: clientCreateSchema.optional(),
    /** Only the fields the coordinator ticked; applied to the existing client. */
    clientUpdate: clientUpdateSchema.optional(),
    passport: passportSchema.omit({ sourceDocumentId: true }).optional(),
    document: z.object({
      category: z.enum(DOCUMENT_CATEGORIES),
      notes: optText(1000),
      isConfidential: z.boolean().default(false),
    }),
  })
  .refine((v) => Boolean(v.clientId) !== Boolean(v.newClient), { message: 'client_or_new_client', path: ['clientId'] });
export type ScanApplyInput = z.infer<typeof scanApplySchema>;

export const scanSettingsSchema = z.object({
  /** Send scans to the AI extraction service (only possible when ANTHROPIC_API_KEY is set). */
  aiEnabled: z.boolean(),
  /** Days after which unreviewed scans are discarded and their files deleted. */
  retentionDays: z.coerce.number().int().min(1).max(365),
});
export type ScanSettings = z.infer<typeof scanSettingsSchema>;

// ── Tasks ────────────────────────────────────────────────────────────
export const taskSchema = z.object({
  clientId: optUuid,
  title: reqText(200),
  description: optText(2000),
  dueDate: optDate,
  priority: z.enum(TASK_PRIORITIES).default('MEDIUM'),
  assignedToId: optUuid,
  notes: optText(2000),
});
export const taskUpdateSchema = taskSchema.partial().extend({ status: z.enum(TASK_STATUSES).optional() });

// ── Communications ───────────────────────────────────────────────────
export const communicationSchema = z.object({
  occurredAt: z.coerce.date().default(() => new Date()),
  channel: z.enum(COMMUNICATION_CHANNELS),
  language: z.enum(LANGUAGES),
  category: z.enum(MESSAGE_CATEGORIES),
  summary: reqText(5000),
  followUpRequired: z.boolean().default(false),
  nextFollowUpAt: optDate,
});
export const communicationUpdateSchema = communicationSchema.partial().extend({
  followUpDone: z.boolean().optional(),
});
export const templateSchema = z.object({
  key: z.string().trim().min(2).max(60).regex(/^[a-z0-9_]+$/),
  language: z.enum(LANGUAGES),
  name: reqText(120),
  subject: optText(200),
  body: reqText(5000),
  isActive: z.boolean().default(true),
});

// ── Payments ─────────────────────────────────────────────────────────
export const paymentSchema = z.object({
  currency: z.string().trim().length(3).toUpperCase().default('EUR'),
  packagePrice: money,
  depositRequired: money,
  amountReceived: money,
  paymentDate: optDate,
  paymentReference: optText(100),
  status: z.enum(PAYMENT_STATUSES).default('NOT_STARTED'),
  notes: optText(2000),
});

// ── Settings ─────────────────────────────────────────────────────────
export const readinessConfigSchema = z.object({
  requireAppointmentConfirmed: z.boolean(),
  requireFlightConfirmed: z.boolean(),
  requireAccommodation: z.boolean(),
  requireTransfer: z.boolean(),
  requiredDocumentCategories: z.array(z.enum(DOCUMENT_CATEGORIES)),
  readyThreshold: z.number().min(1).max(100),
  almostReadyThreshold: z.number().min(0).max(100),
});
export type ReadinessConfig = z.infer<typeof readinessConfigSchema>;

export const clinicSettingsSchema = z.object({
  clinicName: reqText(200),
  clinicAddress: optText(300),
  clinicPhone: optText(60),
  clinicEmail: optText(200),
  upcomingWindowDays: z.coerce.number().int().min(1).max(90),
});
export type ClinicSettings = z.infer<typeof clinicSettingsSchema>;

// ── Lists & exports ──────────────────────────────────────────────────
export const clientListQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(CLIENT_STATUSES).optional(),
  stage: z.enum(JOURNEY_STAGES).optional(),
  language: z.enum(LANGUAGES).optional(),
  countryId: z.string().uuid().optional(),
  treatmentTypeId: z.string().uuid().optional(),
  coordinatorId: z.string().uuid().optional(),
  archived: z.enum(['true', 'false', 'all']).default('false'),
  from: z.coerce.date().optional(),
  to: z.coerce.date().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
  sort: z.enum(['registeredAt', 'lastName', 'reference', 'updatedAt']).default('registeredAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
});
export type ClientListQuery = z.infer<typeof clientListQuerySchema>;

export const exportRequestSchema = z.object({
  clientIds: z.array(z.string().uuid()).max(5000).optional(),
  filters: clientListQuerySchema.omit({ page: true, pageSize: true }).partial().optional(),
  scope: z.enum(['all', 'pending_confirmations', 'confirmed_bookings']).default('all'),
});
export const pdfRequestSchema = z.object({
  clientIds: z.array(z.string().uuid()).max(5000).optional(),
  all: z.boolean().default(false),
  language: z.enum(LANGUAGES).default('fr'),
  template: z.enum(['itinerary', 'internal', 'appointments']).default('itinerary'),
});

// ── Partners, checklists ─────────────────────────────────────────────
export const partnerLinkSchema = z.object({ partnerId: uuid });
export const copyTravelSchema = z.object({
  flights: z.boolean().default(true),
  accommodation: z.boolean().default(true),
  transfers: z.boolean().default(true),
});

export const checklistItemSchema = z.object({
  key: z.string().trim().min(1).max(40).regex(/^[a-z0-9_]+$/),
  title: reqText(200),
  /** Due this many days before the first appointment (negative = after). Empty = no due date. */
  daysBefore: z.union([z.null(), z.coerce.number().int().min(-60).max(180)]).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
});
export const pathwayChecklistsSchema = z.object({
  COORDINATED: z.array(checklistItemSchema).max(30),
  IMMERSIVE: z.array(checklistItemSchema).max(30),
});
export type PathwayChecklists = z.infer<typeof pathwayChecklistsSchema>;

// ── Quotes & invoices ────────────────────────────────────────────────
export const quoteItemSchema = z.object({
  description: reqText(300),
  quantity: z.coerce.number().min(0.01).max(1000),
  unitPrice: z.coerce.number().min(0).max(10_000_000),
});
export const quoteSchema = z.object({
  kind: z.enum(QUOTE_KINDS).default('QUOTE'),
  status: z.enum(QUOTE_STATUSES).default('DRAFT'),
  language: z.enum(LANGUAGES).default('fr'),
  currency: z.string().trim().length(3).toUpperCase().default('EUR'),
  items: z.array(quoteItemSchema).min(1).max(50),
  discount: z.coerce.number().min(0).max(10_000_000).default(0),
  issueDate: optDate,
  dueDate: optDate,
  notes: optText(2000),
});
export function quoteTotal(items: { quantity: number; unitPrice: number }[], discount = 0) {
  const sub = items.reduce((s, i) => s + Math.round(i.quantity * i.unitPrice * 100), 0) / 100;
  return { subtotal: sub, total: Math.max(0, Math.round((sub - discount) * 100) / 100) };
}

// ── MFA ──────────────────────────────────────────────────────────────
export const mfaCodeSchema = z.object({ code: z.string().trim().min(6).max(20) });
export const mfaLoginSchema = z.object({ mfaToken: z.string().min(10).max(2000), code: z.string().trim().min(6).max(20) });
export const securitySettingsSchema = z.object({ requireMfa: z.boolean() });

// ── Website enquiries (public webhook) ───────────────────────────────
export const enquiryWebhookSchema = z.object({
  firstName: z.string().trim().max(100).optional(),
  lastName: z.string().trim().max(100).optional(),
  fullName: z.string().trim().max(200).optional(),
  email: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  country: z.string().trim().max(100).optional(),
  language: z.string().trim().max(20).optional(),
  treatment: z.string().trim().max(200).optional(),
  message: z.string().trim().max(5000).optional(),
  source: z.string().trim().max(100).optional(),
});
export type EnquiryWebhook = z.infer<typeof enquiryWebhookSchema>;

// ── Notifications / retention ────────────────────────────────────────
export const reminderSettingsSchema = z.object({
  digestHour: z.coerce.number().int().min(0).max(23),
  flightReminderHours: z.coerce.number().int().min(6).max(168),
  flightReminderTemplateKey: z.string().trim().max(60),
  /** Name of the approved WhatsApp Business template used outside the 24-hour window ('' = plain text only). */
  whatsappTemplateName: z.string().trim().max(100),
});
export type ReminderSettings = z.infer<typeof reminderSettingsSchema>;
export const retentionSettingsSchema = z.object({ retentionYears: z.coerce.number().int().min(1).max(30) });
export const anonymiseSchema = z.object({ confirmReference: z.string().trim().min(3).max(40) });
export const whatsappSendSchema = z.object({ clientId: uuid, body: reqText(4096), category: z.enum(MESSAGE_CATEGORIES).default('OTHER') });
