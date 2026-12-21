# Database

PostgreSQL 16, managed with Prisma (`prisma/schema.prisma`).

**Conventions:** UUID primary keys, snake_case table and column names, `created_at`/`updated_at` timestamps, and foreign keys with explicit `ON DELETE` rules. Clients and documents are archived with `archived_at` rather than deleted. Indexes cover search, duplicate detection and calendar queries.

| Table | Purpose |
|---|---|
| users, roles, permissions, user_roles, role_permissions | Staff accounts and RBAC |
| sessions | Server-side sessions: expiry, idle timeout and revocation |
| notification_preferences | Per-user notification settings |
| countries | All ISO countries with FR/EN/AR names, dialling code and language group |
| treatment_types | Admin-managed treatment categories (FR/EN/AR names, active flag, order) |
| doctors, clinic_locations | Resources. `clinic_locations.is_exclusive` marks rooms that can't be double-booked. |
| clients | Client records. Includes `*_norm` columns used for duplicate detection. |
| client_journey_events | History of journey-stage changes |
| clinical_notes | **Isolated** clinical notes, encrypted with AES-256-GCM (needs `clinical:read`) |
| client_treatments | A client's treatment(s) and their status |
| appointments, appointment_history | Appointments and every change made to them |
| flight_bookings, accommodation, airport_transfers | Travel arrangements, all entered manually |
| documents | Metadata for the encrypted files: storage key, SHA-256, replacement chain, confidential flag |
| client_passports | One current passport per client. `passport_number_encrypted` is AES-256-GCM; `mrz_verified` is true when read from an MRZ whose check digits all matched; `source_document_id` points to the filed scan. |
| document_scans | Scans waiting for review (PROCESSING → READY/FAILED → APPLIED or DISCARDED). `result_encrypted` holds the extracted fields and text, encrypted, and is cleared once applied or discarded. On apply the same encrypted file becomes a `documents` row. |
| tasks | Manual tasks. Automatic pending actions are computed and not stored. |
| communication_logs, message_templates | Communication history and FR/AR/EN templates |
| payment_records | Administrative payment tracking only |
| audit_logs | Who did what, when and from where. Document contents and clinical note text are never logged. |
| system_settings | Clinic details and readiness configuration (JSON) |
| import_jobs | Excel import previews until they are committed |

**Transactions** wrap the critical multi-step writes: creating a client (reference, duplicate check and journey event), creating, rescheduling or changing the status of an appointment (conflict check and history), replacing a document, changing user roles, and applying a scan (client create/update, passport, document and scan status together).

**Migrations** live in `prisma/migrations/`. Apply them in production with `npx prisma migrate deploy`.
