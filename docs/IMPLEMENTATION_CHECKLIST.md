# Implementation checklist

## Phase 1: Foundation ✅
- [x] npm-workspaces monorepo (backend, frontend, shared)
- [x] Prisma schema (28 tables) and initial migration
- [x] Authentication (Argon2id, sessions, lockout, CSRF) and RBAC
- [x] i18n framework (FR default, AR with RTL, EN) and the application shell
- [x] Coordinator dashboard

## Phase 2: Client management ✅
- [x] Registration, editing, profile, archiving
- [x] Search (Unicode and accent-insensitive), filters, pagination
- [x] Searchable country selector (grouped by language), international phone input
- [x] Duplicate detection (e-mail, phone, name + date of birth) with a confirmation step

## Phase 3: Booking & travel ✅
- [x] Treatment categories (admin-managed) and client treatments
- [x] Appointments: day, week, month and list views; reschedule, cancel, confirm, history; conflict prevention
- [x] Flights (outbound and return), accommodation, airport transfers, travel summary

## Phase 4: Operations ✅
- [x] Encrypted document storage, replacement, verification, confidential flag
- [x] Automatic pending actions and manual tasks (overdue tasks highlighted)
- [x] Journey tracker (13 stages, manual, exceptions allowed)
- [x] Communication history, follow-ups, FR/AR/EN templates, WhatsApp and e-mail links
- [x] Configurable travel readiness indicator
- [x] Payment tracking (optional, administrative only)

## Phase 5: Reporting ✅
- [x] PDFs: itinerary, internal report, appointment summary, each in FR/AR/EN, with headers, footers and page numbers
- [x] Bulk PDF export (selected or all clients) as a ZIP
- [x] Excel workbook with 8 sheets: frozen headers, filters, date formats, status colours, statistics
- [x] Export by filters (status, stage, language, country, treatment, date range), selection and scope
- [x] Excel import: column mapping, validation, duplicate detection, preview, explicit confirmation, no overwrites

## Phase 6: Security & deployment ✅ (operations tasks remain for the clinic)
- [x] 49 API tests and 3 Playwright end-to-end scenarios
- [x] Audit log with an admin viewer
- [x] Dockerfile, docker-compose (PostgreSQL, app, Caddy HTTPS), backup and restore scripts
- [ ] **Clinic:** GDPR and legal assessment, retention policy, disk encryption, off-site backups (see security.md)

## Clinic defaults ✅
- [x] Placeholder clinic details, treatment list, doctor and rooms seeded
- [x] Coordinated / Immersive treatment pathway (migration `20261203120000_treatment_pathway`)
- [x] Ercan (ECN) / Larnaca (LCA) airport defaults, airport welcome template, `Asia/Nicosia` time zone, brand colour
- [ ] Clinic logo as PNG: put it in `apps/frontend/public/clinic-logo.png` and `apps/backend/assets/clinic-logo.png`
- [ ] Set the clinic name, address, phone and e-mail under Settings → Clinic.

## Feature pack ✅ (migrations `20261203140000_add_turkish`, `20261203140100_feature_pack`)
- [x] Driver sheet (JSON/text/PDF), pathway checklists with editor, linked partners with travel copy
- [x] Turkish interface, PDFs, Excel headers and templates
- [x] Website enquiry webhook, lead-source statistics
- [x] Daily digest e-mail and consent-based flight reminders (deduplicated, logged)
- [x] WhatsApp Business API send + inbound logging (optional)
- [x] Quotes & invoices with PDFs
- [x] Private ICS calendar feed
- [x] TOTP 2FA with recovery codes, admin enforcement and reset
- [x] GDPR export, anonymisation, retention review
- [ ] Test SMTP, WhatsApp and the website form against the real services (only mocked in tests)
- [ ] Have the accountant check the invoice layout (VAT/KDV wording, mandatory details)
- [ ] Add Turkish treatment names if needed (currently English is shown)

## Known limitations / next steps
- The initial migration SQL was generated offline (see the README). Run `npx prisma migrate dev` once to confirm there is no drift.
- The daily digest and reminders need SMTP and/or WhatsApp configured; without them, flight reminders become tasks.
- The PDFs use DejaVu Sans for Latin and Arabic text. For more elegant Arabic typography, put Noto Naskh Arabic files in `PDF_FONT_DIR` and point the font registration at them.
- The frontend is a single ~650 kB JavaScript bundle (≈180 kB gzipped). Route-level code splitting could reduce the first load.
- The frontend has no component unit tests. The key flows are covered by the Playwright tests.
