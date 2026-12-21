import type { DocumentCategory, ReadinessConfig } from './index.js';

export const DEFAULT_READINESS_CONFIG: ReadinessConfig = {
  requireAppointmentConfirmed: true,
  requireFlightConfirmed: true,
  requireAccommodation: true,
  requireTransfer: true,
  requiredDocumentCategories: ['PASSPORT'],
  readyThreshold: 100,
  almostReadyThreshold: 60,
};

export interface ReadinessInput {
  accommodationRequired: boolean;
  transferRequired: boolean;
  appointments: { status: string }[];
  flights: { status: string; direction: string }[];
  accommodations: { status: string }[];
  transfers: { status: string; type: string }[];
  documents: { category: string; status: string; archivedAt?: Date | string | null }[];
}

export type ReadinessLevel = 'READY' | 'ALMOST_READY' | 'ATTENTION';
export interface ReadinessItem {
  key: string;
  met: boolean;
  /** Document category, for document requirements */
  category?: DocumentCategory;
}
export interface ReadinessResult {
  percentage: number;
  level: ReadinessLevel;
  items: ReadinessItem[];
  outstanding: ReadinessItem[];
}

/**
 * Travel readiness only — this is NOT medical eligibility or clinical clearance.
 */
export function computeReadiness(input: ReadinessInput, cfg: ReadinessConfig = DEFAULT_READINESS_CONFIG): ReadinessResult {
  const items: ReadinessItem[] = [];
  if (cfg.requireAppointmentConfirmed) {
    items.push({ key: 'appointment_confirmed', met: input.appointments.some((a) => a.status === 'CONFIRMED') });
  }
  if (cfg.requireFlightConfirmed) {
    items.push({
      key: 'flight_confirmed',
      met: input.flights.some((f) => f.direction === 'OUTBOUND' && f.status === 'CONFIRMED'),
    });
  }
  if (cfg.requireAccommodation && input.accommodationRequired) {
    items.push({ key: 'accommodation_confirmed', met: input.accommodations.some((a) => a.status === 'CONFIRMED') });
  }
  if (cfg.requireTransfer && input.transferRequired) {
    items.push({
      key: 'transfer_arranged',
      met: input.transfers.some((t) => t.type === 'ARRIVAL' && t.status === 'CONFIRMED'),
    });
  }
  for (const cat of cfg.requiredDocumentCategories) {
    items.push({
      key: 'document_received',
      category: cat,
      met: input.documents.some(
        (d) => d.category === cat && !d.archivedAt && (d.status === 'RECEIVED' || d.status === 'VERIFIED'),
      ),
    });
  }
  const applicable = items.length;
  const met = items.filter((i) => i.met).length;
  const percentage = applicable === 0 ? 100 : Math.round((met / applicable) * 100);
  const level: ReadinessLevel =
    percentage >= cfg.readyThreshold ? 'READY' : percentage >= cfg.almostReadyThreshold ? 'ALMOST_READY' : 'ATTENTION';
  return { percentage, level, items, outstanding: items.filter((i) => !i.met) };
}
