// API response shapes used by the frontend.
export interface Country { id: string; iso2: string; nameFr: string; nameEn: string; nameAr: string; dialCode: string; languageGroup: string }
export interface TreatmentType { id: string; code: string; nameFr: string; nameEn: string; nameAr: string; isActive: boolean; sortOrder: number }
export interface Doctor { id: string; name: string; specialty: string | null; email: string | null; phone: string | null; isActive: boolean }
export interface Location { id: string; name: string; address: string | null; isExclusive: boolean; isActive: boolean }
export interface Staff { id: string; name: string }
export interface Template { id: string; key: string; language: 'fr' | 'ar' | 'en' | 'tr'; name: string; subject: string | null; body: string; isActive: boolean }
export interface UserRef { id: string; name: string }
export interface ClientRef { id: string; reference: string; firstName: string; lastName: string; preferredLanguage?: string; phone?: string | null; whatsapp?: string | null }

export interface ClientTreatment { id: string; clientId: string; treatmentTypeId: string; treatmentType: TreatmentType; status: string; plannedDate: string | null; notes: string | null }
export interface Appointment {
  id: string; clientId: string; appointmentType: string; treatmentTypeId: string | null; doctorId: string | null; locationId: string | null;
  startAt: string; endAt: string; durationMinutes: number; status: string; confirmedAt: string | null; cancellationReason: string | null; notes: string | null;
  doctor?: Doctor | null; location?: Location | null; treatmentType?: TreatmentType | null; client?: ClientRef;
  history?: { id: string; action: string; fromStatus: string | null; toStatus: string | null; previousStartAt: string | null; newStartAt: string | null; note: string | null; createdAt: string; changedBy: UserRef | null }[];
}
export interface Flight {
  id: string; clientId: string; direction: string; airline: string | null; flightNumber: string | null; departureAirport: string | null; arrivalAirport: string | null;
  departureCountryId: string | null; departureCountry?: Country | null; departureAt: string | null; arrivalAt: string | null; bookingReference: string | null;
  status: string; confirmedAt: string | null; ticketDocumentId: string | null; notes: string | null; client?: ClientRef;
}
export interface Accommodation { id: string; clientId: string; name: string; address: string | null; checkIn: string | null; checkOut: string | null; bookingReference: string | null; status: string; documentId: string | null; notes: string | null; client?: ClientRef }
export interface Transfer { id: string; clientId: string; type: string; pickupAt: string | null; pickupLocation: string | null; destination: string | null; provider: string | null; dropOffArrangement: string | null; status: string; notes: string | null; client?: ClientRef }
export interface DocumentRow { id: string; clientId: string; category: string; status: string; originalName: string; mimeType: string; sizeBytes: number; isConfidential: boolean; notes: string | null; replacesId: string | null; createdAt: string; uploadedBy: UserRef | null; client?: ClientRef }
export interface Task { id: string; clientId: string | null; title: string; description: string | null; dueDate: string | null; priority: string; status: string; notes: string | null; assignedTo: UserRef | null; createdBy?: UserRef | null; completedAt: string | null; client?: ClientRef | null }
export interface Communication { id: string; clientId: string; occurredAt: string; channel: string; language: string; category: string; summary: string; inbound?: boolean; followUpRequired: boolean; nextFollowUpAt: string | null; followUpDoneAt: string | null; createdBy: UserRef | null; client?: ClientRef }
export interface Payment { id: string; clientId: string; currency: string; packagePrice: string | null; depositRequired: string | null; amountReceived: string; paymentDate: string | null; paymentReference: string | null; status: string; notes: string | null }
export interface ReadinessItem { key: string; met: boolean; category?: string }
export interface Readiness { percentage: number; level: 'READY' | 'ALMOST_READY' | 'ATTENTION'; items: ReadinessItem[]; outstanding: ReadinessItem[] }
export interface PendingAction { key: string; type: string; severity: 'high' | 'medium' | 'low'; clientId: string; client: { reference: string; firstName: string; lastName: string }; dueAt: string | null; entityId?: string; meta?: Record<string, unknown> }

export interface ClientListItem {
  id: string; reference: string; firstName: string; lastName: string; dateOfBirth: string | null; gender: string | null; city: string | null;
  preferredLanguage: 'fr' | 'ar' | 'en' | 'tr'; email: string | null; phone: string | null; whatsapp: string | null; status: string; journeyStage: string;
  registeredAt: string; archivedAt: string | null; nationality: Country | null; residenceCountry: Country | null; assignedCoordinator: UserRef | null;
  treatments: ClientTreatment[]; nationalityId: string | null; residenceCountryId: string | null; emergencyContactName: string | null;
  emergencyContactPhone: string | null; assignedCoordinatorId: string | null; source: string | null; adminNotes: string | null;
  accommodationRequired: boolean; transferRequired: boolean; needsFollowUp: boolean; updatedAt: string;
  treatmentPathway: 'COORDINATED' | 'IMMERSIVE' | null;
  consentAutoMessages: boolean; anonymisedAt: string | null; partnerId: string | null;
}
export interface ClientDetail extends ClientListItem {
  appointments: Appointment[]; flights: Flight[]; accommodations: Accommodation[]; transfers: Transfer[]; documents: DocumentRow[]; tasks: Task[];
  communications: Communication[]; payments?: Payment[]; quotes?: Quote[]; readiness: Readiness;
  partner?: ClientRef | null;
  journeyEvents: { id: string; fromStage: string | null; toStage: string; note: string | null; createdAt: string; changedBy: UserRef | null }[];
}
export interface Paged<T> { total: number; page: number; pageSize: number; items: T[] }

export interface QuoteItem { description: string; quantity: number; unitPrice: number }
export interface Quote {
  id: string; clientId: string; kind: 'QUOTE' | 'INVOICE'; number: string; status: string; items: QuoteItem[]; discount: string; total: string;
  currency: string; issueDate: string; dueDate: string | null; language: string; notes: string | null; createdAt: string;
}

// ── Passport & scans ─────────────────────────────────────────────────
export interface Passport {
  id: string; clientId: string; documentType: string | null; passportNumber: string;
  issuingCountryId: string | null; nationalityId: string | null; issuingCountry: Country | null; nationality: Country | null;
  surname: string | null; givenNames: string | null; sex: 'F' | 'M' | 'X' | null; dateOfBirth: string | null; placeOfBirth: string | null;
  issueDate: string | null; expiryDate: string | null; issuingAuthority: string | null; mrzVerified: boolean; notes: string | null;
  sourceDocumentId: string | null; updatedAt: string; updatedBy: UserRef | null;
}
export interface ScanRow {
  id: string; kind: import('@ivf/shared').ScanKind; status: import('@ivf/shared').ScanStatus; clientId: string | null; documentId: string | null;
  originalName: string; mimeType: string; sizeBytes: number; isConfidential: boolean; engine: string | null; error: string | null;
  appliedAt: string | null; createdAt: string; client: ClientRef | null; createdBy: UserRef | null;
}
export interface ScanDetail extends ScanRow {
  result: import('@ivf/shared').ScanResult | null;
  matches: { id: string; reference: string; firstName: string; lastName: string; dateOfBirth: string | null; email: string | null; phone: string | null; reasons: string[] }[];
}
