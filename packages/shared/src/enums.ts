// Mirrors the Prisma enums so the frontend can use them without importing Prisma.
export const LANGUAGES = ['fr', 'ar', 'en', 'tr'] as const;
export type Language = (typeof LANGUAGES)[number];

export const GENDERS = ['FEMALE', 'MALE', 'OTHER', 'UNDISCLOSED'] as const;
export const CLIENT_STATUSES = ['ENQUIRY', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const;
export type ClientStatus = (typeof CLIENT_STATUSES)[number];

export const JOURNEY_STAGES = [
  'NEW_ENQUIRY',
  'REGISTERED',
  'TREATMENT_SELECTED',
  'APPOINTMENT_REQUESTED',
  'APPOINTMENT_CONFIRMED',
  'FLIGHT_BOOKED',
  'ACCOMMODATION_ARRANGED',
  'TRAVEL_READY',
  'ARRIVED',
  'IN_TREATMENT',
  'DEPARTED',
  'FOLLOW_UP',
  'COMPLETED',
] as const;
export type JourneyStage = (typeof JOURNEY_STAGES)[number];

export const TREATMENT_STATUSES = ['PLANNED', 'IN_PROGRESS', 'ON_HOLD', 'COMPLETED', 'CANCELLED'] as const;
export const APPOINTMENT_STATUSES = [
  'REQUESTED',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'RESCHEDULED',
  'CANCELLED',
  'COMPLETED',
  'NO_SHOW',
] as const;
export type AppointmentStatus = (typeof APPOINTMENT_STATUSES)[number];
/** Statuses that occupy a doctor / exclusive room slot. */
export const BLOCKING_APPOINTMENT_STATUSES: AppointmentStatus[] = [
  'REQUESTED',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'RESCHEDULED',
];

export const FLIGHT_STATUSES = ['NOT_BOOKED', 'BOOKING_PENDING', 'BOOKED', 'CONFIRMED', 'CHANGED', 'CANCELLED'] as const;
export const FLIGHT_DIRECTIONS = ['OUTBOUND', 'RETURN'] as const;
export const ARRANGEMENT_STATUSES = ['NOT_ARRANGED', 'PENDING', 'CONFIRMED', 'CANCELLED'] as const;
export const TRANSFER_TYPES = ['ARRIVAL', 'DEPARTURE', 'OTHER'] as const;
export const DOCUMENT_CATEGORIES = [
  'PASSPORT',
  'FLIGHT_TICKET',
  'HOTEL_CONFIRMATION',
  'APPOINTMENT_CONFIRMATION',
  'CONSENT',
  'PATIENT_FORM',
  'MEDICAL_REPORT',
  'LAB_RESULT',
  'OTHER',
] as const;
export type DocumentCategory = (typeof DOCUMENT_CATEGORIES)[number];
/** Categories that hold medical information (shown together under "Medical documents"). */
export const MEDICAL_DOCUMENT_CATEGORIES: DocumentCategory[] = ['MEDICAL_REPORT', 'LAB_RESULT'];

/** What a scanned file is expected to contain; decides how details are extracted from it. */
export const SCAN_KINDS = ['PATIENT_FORM', 'PASSPORT', 'MEDICAL'] as const;
export type ScanKind = (typeof SCAN_KINDS)[number];
export const SCAN_STATUSES = ['PROCESSING', 'READY', 'FAILED', 'APPLIED', 'DISCARDED'] as const;
export type ScanStatus = (typeof SCAN_STATUSES)[number];
export const DOCUMENT_STATUSES = ['RECEIVED', 'VERIFIED', 'REJECTED', 'REPLACED'] as const;
export const TASK_PRIORITIES = ['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const;
export const TASK_STATUSES = ['OPEN', 'DONE', 'CANCELLED'] as const;
export const COMMUNICATION_CHANNELS = ['WHATSAPP', 'EMAIL', 'PHONE', 'SMS', 'IN_PERSON', 'OTHER'] as const;
export const MESSAGE_CATEGORIES = [
  'ENQUIRY',
  'APPOINTMENT',
  'TRAVEL',
  'DOCUMENTS',
  'PAYMENT',
  'FOLLOW_UP',
  'OTHER',
] as const;
export const PAYMENT_STATUSES = [
  'NOT_STARTED',
  'DEPOSIT_PENDING',
  'DEPOSIT_PAID',
  'PARTIALLY_PAID',
  'PAID',
  'REFUNDED',
  'CANCELLED',
] as const;

export const ROLE_KEYS = ['admin', 'coordinator', 'viewer', 'clinical'] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

export const PERMISSIONS = [
  'clients:read',
  'clients:write',
  'clients:archive',
  'appointments:read',
  'appointments:write',
  'travel:read',
  'travel:write',
  'documents:read',
  'documents:write',
  'documents:confidential',
  'tasks:read',
  'tasks:write',
  'communications:read',
  'communications:write',
  'payments:read',
  'payments:write',
  'reports:export',
  'import:run',
  'clinical:read',
  'clinical:write',
  'settings:manage',
  'users:manage',
  'audit:read',
  'gdpr:manage',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const READ_ONLY: Permission[] = PERMISSIONS.filter((p) => p.endsWith(':read') && !p.startsWith('clinical') && p !== 'audit:read');


export const ROLE_PERMISSIONS: Record<RoleKey, Permission[]> = {
  admin: [...PERMISSIONS],
  coordinator: PERMISSIONS.filter(
    (p) => !['settings:manage', 'users:manage', 'audit:read', 'gdpr:manage', 'clinical:read', 'clinical:write', 'documents:confidential'].includes(p),
  ),
  viewer: READ_ONLY,
  clinical: [...READ_ONLY, 'clinical:read', 'clinical:write', 'documents:confidential'],
};

/** Clinic time zone (Cyprus). All dates are shown and entered in this zone. */
export const CLINIC_TIMEZONE = 'Asia/Nicosia';

/** Airports commonly used by patients travelling to the clinic. */
export const CLINIC_AIRPORTS = [
  { code: 'ECN', name: 'Ercan (ECN) — North Cyprus' },
  { code: 'LCA', name: 'Larnaca (LCA)' },
] as const;

export const TREATMENT_PATHWAYS = ['COORDINATED', 'IMMERSIVE'] as const;
export type TreatmentPathway = (typeof TREATMENT_PATHWAYS)[number];

export const QUOTE_KINDS = ['QUOTE', 'INVOICE'] as const;
export const QUOTE_STATUSES = ['DRAFT', 'SENT', 'ACCEPTED', 'PAID', 'CANCELLED'] as const;
