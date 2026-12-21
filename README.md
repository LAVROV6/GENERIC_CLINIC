# IVF Client Coordination & Travel Management

A lightweight, coordinator-operated CRM for IVF clinics that treat international patients. The defaults assume a clinic in Cyprus. It manages international clients from the first enquiry to departure and follow-up: appointments, flights, accommodation, airport transfers, documents, communications, pending actions and travel readiness. It also produces PDF reports (French, Arabic or English) and Excel exports and imports.

- **The interface is in French (default), Arabic (full right-to-left layout), English and Turkish.** PDFs, Excel exports and message templates exist in all four languages.
- **Clients never log in.** Coordinators enter and maintain every record.
- **This is not a hospital system.** It makes no clinical decisions, and travel readiness is kept separate from medical clearance.

For a French guide aimed at the coordinator, see [docs/guide-coordinateur.md](docs/guide-coordinateur.md).

## Defaults

- **Clinic details** start as placeholders (`Demo IVF Clinic`). Set the real name, address, phone and e-mail under **Paramètres → Clinique**.
- **Treatment categories** cover common fertility services: IVF, egg, sperm and embryo donation, gender selection, cytoplasmic transfer, tandem IVF, surrogacy IVF, egg, sperm and embryo freezing, PGD and NGS, laparoscopy and hysteroscopy, sperm retrieval, pregnancy monitoring, cerclage and delivery. ICSI, FET, consultation and others are there too. Admins can deactivate any of them.
- **Treatment pathway** is recorded for each client: *Coordinated* (tests at home and about 1 week in Cyprus) or *Immersive* (full cycle in Cyprus, about 3 weeks). It also appears on PDFs and in the Excel export.
- **Airports:** Ercan (ECN) is the default arrival airport, and Larnaca (LCA) is also suggested. The flight form reminds coordinators that arriving through LCA means crossing the checkpoint to the North with a passport. There is an *Airport welcome* message template in FR, AR and EN.
- **Time zone** is `Asia/Nicosia`, used everywhere.
- **Starting resources:** a placeholder doctor, a clinic location and an exclusive transfer room are created on an empty install.
- **Look and feel:** indigo brand colours (`#312e81`, accent `#4f46e5`) on cool grey, the Manrope font (Noto Sans Arabic in Arabic), pill buttons and rounded cards. The fonts are bundled with the app, so nothing loads from Google. Colours live in `apps/frontend/tailwind.config.js`.
- **Logo:** none is included, so the app shows a text wordmark. To use your own, save it as a PNG (WebP does not work in PDFs) in two places:
  - `apps/frontend/public/clinic-logo.png` for the sidebar
  - `apps/backend/assets/clinic-logo.png` for the PDF headers, or set `CLINIC_LOGO_PATH`

---

## Stack

| Layer | Technology |
|---|---|
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, React Router, TanStack Query, i18next |
| Backend | Node.js (≥ 20.19), Express, TypeScript, Prisma 7 (with the `pg` driver adapter), Zod |
| Database | PostgreSQL 16 |
| Auth | Server-side sessions with a signed JWT in an httpOnly SameSite=Strict cookie, Argon2id, RBAC |
| Documents | PDFKit (Arabic shaping and bidi), ExcelJS, archiver (ZIP) |
| Tests | Vitest + Supertest (API, against a real PostgreSQL database), Playwright (end-to-end) |
| Deployment | Docker, Docker Compose, Caddy (automatic HTTPS) |

The code is a modular monolith in an npm-workspaces monorepo:

```
ivf-client-coordination/
├─ apps/
│  ├─ backend/        Express API (one folder per module: auth, clients, appointments, flights, documents, tasks, reports, exports, …)
│  │  ├─ assets/fonts DejaVu Sans fonts (Latin and Arabic) used for the PDFs
│  │  └─ test/        API test suite
│  └─ frontend/       React app (pages, features, components, i18n, layouts, hooks, lib) and e2e/ Playwright tests
├─ packages/shared/   Zod schemas, enums, readiness calculation and phone helpers, shared by the frontend and backend
├─ prisma/            schema.prisma, migrations/, seed.ts (reference data only)
├─ infrastructure/docker/  Dockerfile and Caddyfile
├─ scripts/           backup.sh and restore.sh
└─ docs/              architecture, database, API, security and the coordinator guide
```

---

## Getting started (local development)

Prerequisites: Node.js 20.19 or newer and PostgreSQL 16, either local or `docker run -p 5432:5432 -e POSTGRES_PASSWORD=… postgres:16`.

```bash
# 1. Install dependencies. This also runs `prisma generate`.
npm install

# 2. Configure
cp .env.example .env
#   Fill in DATABASE_URL, JWT_SECRET and ENCRYPTION_KEY. The commands that generate secrets are in the file.

# 3. Create the database schema and load the reference data
#    (roles, permissions, 243 countries, treatment categories, FR/AR/EN/TR message templates)
npx prisma migrate dev
npm run db:seed

# 4. Create the first administrator. This is interactive; nothing is hard-coded.
npm run setup:admin

# 5. Run the app (two terminals)
npm run dev:backend      # API on http://localhost:4000
npm run dev:frontend     # UI on http://localhost:5173 (proxies /api to the backend)
```

> **About the initial migration:** the SQL in `prisma/migrations/20261202180000_init/` was generated from `schema.prisma`. That was done in an environment that couldn't download Prisma's migration engine, and the SQL was tested against PostgreSQL 16 there. On your machine, `npx prisma migrate dev` checks the database against the schema. If it finds any difference, it offers a small follow-up migration. Accept it and commit it.

Other users are added under **Paramètres → Utilisateurs** by an administrator.

### Roles

| Role | Access |
|---|---|
| `admin` | Everything: settings, users, audit log, clinical notes, confidential documents |
| `coordinator` | Full day-to-day work: clients, appointments, travel, documents, tasks, communications, payments, reports, imports |
| `viewer` | Read-only. No exports. |
| `clinical` | Read-only, plus the isolated, encrypted clinical notes and confidential documents |

Permissions are defined in `packages/shared/src/enums.ts` (`ROLE_PERMISSIONS`). Running `npm run db:seed` again syncs them into the database.

---

## Testing

```bash
# API tests. These need a PostgreSQL database whose name contains "test".
# The schema must be migrated first; the tests truncate that database and seed it.
DATABASE_URL=postgresql://…/ivf_test npx prisma migrate deploy
TEST_DATABASE_URL=postgresql://…/ivf_test npm test
```

There are 49 API tests in 7 files. They cover:

- **Authentication:** Argon2id hashing, lockout after 5 failed attempts, the CSRF header, idle session expiry and logout revocation
- **Role-based access:** viewer, coordinator, clinical and admin permissions, and clinical notes isolated and encrypted
- **Clients:** registration with references and E.164 phone numbers, Unicode and Arabic search, and duplicate detection by e-mail, phone and name + date of birth (with a deliberate override)
- **Appointments:** never auto-confirmed, no double-booking for a doctor or an exclusive room, and simultaneous bookings for the same slot (only one succeeds). Also covers cancelling, re-activating, rescheduling and history.
- **Client isolation:** a flight or document can't be read or changed through another client's URL
- **Documents:** encrypted at rest, checked by file content, replaced with history, and confidential documents hidden from coordinators
- **Pending actions:** they appear and then clear as data is entered. Also covers the readiness percentage, overdue tasks, WhatsApp/e-mail template links and the dashboard.
- **PDF:** French, English and Arabic. When `pdftotext` is installed, the text is checked too.
- **Bulk exports:** ZIP files and the 8-sheet Excel workbook with its scopes
- **Excel import:** column mapping, validation and duplicate detection. Existing clients are never overwritten, and an import can't be committed twice.

End-to-end tests (Playwright) run against a running server that serves the built frontend:

```bash
npm run build
npm start                                  # serves the API and apps/frontend/dist on :4000
npx playwright install chromium            # once
E2E_EMAIL=admin@… E2E_PASSWORD=… npm run e2e
```

They cover French as the default language, switching to Arabic (RTL) and English, registering a client, the duplicate warning, adding an appointment and a flight, pending actions, and the calendar and reports pages.

---

## Production deployment (Docker)

```bash
cp .env.example .env        # set POSTGRES_PASSWORD, JWT_SECRET, ENCRYPTION_KEY, DOMAIN
docker compose up -d --build
docker compose exec app npx tsx apps/backend/src/scripts/create-admin.ts
```

- **Caddy** obtains HTTPS certificates automatically for `DOMAIN` and adds HSTS.
- **On every start**, the app container runs `prisma migrate deploy` and the idempotent seed.
- **Backups:** `scripts/backup.sh` writes a database dump plus the encrypted document store. Schedule it with cron and copy the archives off the server. `scripts/restore.sh` restores one.
- **`ENCRYPTION_KEY`:** keep it in a password manager, separate from the backups. Without it, stored documents can't be decrypted.

More detail is in [docs/security/security.md](docs/security/security.md).

## Feature pack (Dec 2026)

| Feature | Where | Notes |
|---|---|---|
| **Driver sheet** | Vols et voyages → Feuille chauffeur | The day's transfers plus outbound arrivals with no transfer. PDF (landscape) or text you can paste into WhatsApp. Defaults to tomorrow. |
| **Pathway checklists** | Paramètres → Checklists par parcours | Tasks created when a client gets a Coordinated/Immersive pathway. Due dates count back from the first appointment. Re-apply from the client's *Tâches* tab. Duplicates are never created. |
| **Linked partners** | Client → Aperçu → Partenaire | Links two client records both ways. Copy flights, hotel and transfers to the partner in one click. The driver sheet counts 2 passengers. |
| **Turkish** | Language switcher (TR) | Interface, PDFs, Excel headers and templates. Country names come from the browser/ICU; treatment names fall back to English until you add Turkish ones. |
| **Website enquiries** | `POST /api/public/enquiries` | Webhook for the clinic's site form (flat JSON or Fillout format). Creates an *Enquiry* client, or flags an existing one found by e-mail/phone. Needs `ENQUIRY_WEBHOOK_SECRET`. Lead sources and conversion rates are in *Rapports*. |
| **Reminders** | Paramètres → Intégrations et rappels | Daily e-mail summary for users who tick *Résumé quotidien*. Flight reminder to clients who consented (WhatsApp → e-mail → a task for manual sending). Every reminder is sent at most once and logged. |
| **WhatsApp Business API** | *Utiliser un modèle* → *Envoyer via WhatsApp Business* | Optional. Without it, the wa.me links still work. Incoming messages from known clients can be logged. |
| **Quotes & invoices** | Client → Paiements | QUO-/INV-YYYY-NNNN numbering, PDF in the client's language, quote → invoice conversion. Have your accountant confirm the legal format. |
| **Calendar sync** | Paramètres → Profil | Private ICS link for Google/Apple/Outlook. Events show the client reference only. Revoke or rotate any time. |
| **Two-factor authentication** | Paramètres → Profil; admin: Sécurité | TOTP apps + 8 one-time recovery codes. Admins can require 2FA for everyone and reset a user's 2FA. |
| **GDPR tools** | Client header (admin); Paramètres → Sécurité · RGPD | Export a client's data (ZIP). Anonymise with confirmation by reference. Retention period with a review list. |

## Scan & extract, passport details (Dec 2026)

Upload a scan or phone photo of an existing patient's paperwork; the app reads the details, a coordinator checks them side by side with the scan, and one click files everything.

| What | Where | Notes |
|---|---|---|
| **Scan intake** | Menu *Numérisation* (needs `documents:write`) | Drop one or more PDF/JPG/PNG files and pick the type: *Fiche patient*, *Passeport* or *Document médical*. Extraction runs in the background; each scan then opens in a review screen. |
| **Review screen** | Opens after upload, or from *Scans à vérifier* | Scan on the left, extracted fields on the right with a confidence dot (hover it to see the line read). Choose *Nouveau client* or an existing client (likely matches are suggested with the duplicate rules). For an existing client only empty fields are pre-ticked, and the current value is shown under each one. Nothing is written to a client before *Enregistrer et classer*. |
| **Passports** | Client → *Informations personnelles* → *Passeport* | Number (encrypted at rest, masked on screen), names as printed, issuing country, nationality, sex, dates, place of birth, authority. Read from the **MRZ** with ICAO check digits: a green *MRZ vérifiée* badge means every check digit matched. Upside-down or sideways photos are handled. *Pending actions* flags a passport that expires less than 6 months after the trip. |
| **Medical documents** | Client → *Documents* → *Numériser et extraire*; filter *Documents médicaux* | New categories *Fiche patient*, *Compte rendu médical*, *Résultats d’analyses*. For medical scans only the patient's name/date of birth and the document's date and title are read — never results or values — to file it to the right client. |
| **Settings** | Paramètres → Intégrations → *Numérisation* (admin) | Optional AI reading (see below) and how long unreviewed scans are kept (default 30 days; then the file is deleted). |

How the reading works:
- **Local OCR (default):** Tesseract (WebAssembly) on the server, with language models shipped as npm packages, so **no image leaves the server** and no internet access is needed. Text-based PDFs are read directly; scanned PDFs are rendered page by page (first 5 pages). Field labels are recognised in French, English, Turkish and Arabic. Good on printed forms and passport MRZs; weak on handwriting.
- **AI reading (optional):** set `ANTHROPIC_API_KEY` and switch it on under *Numérisation*. Much better on handwriting and poor photos. The scan is sent to Anthropic's API, so **sign a data processing agreement and update your privacy notice first**. A passport MRZ whose check digits pass always wins over the AI's reading.
- Extracted text is stored encrypted while waiting for review and deleted once the scan is filed or discarded.

### Optional integrations (`.env`)

None of these is needed to run the app. Each one was tested only against mocks; check them against the real services before relying on them.

- **E-mail:** `SMTP_URL` (e.g. `smtps://user:pass@smtp.example.com:465`) and `MAIL_FROM`. Use *Envoyer un e-mail de test* to check.
- **WhatsApp Business (Meta Cloud API):** `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`. For incoming messages: `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_LOG_INBOUND=1`, and point the Meta webhook at `https://<domain>/api/public/whatsapp/webhook`. Outside the 24-hour window, WhatsApp only accepts an approved template: enter its name under *Rappels*.
- **Website form:** `ENQUIRY_WEBHOOK_SECRET` (24+ characters). Send it in the `X-Webhook-Secret` header (or `?secret=` if the form tool can't set headers).
- **Scheduler:** `SCHEDULER_ENABLED=1` runs reminders every 5 minutes. With several server instances, enable it on one only.
- **Scanning:** `SCAN_OCR_LANGS` (default `eng+fra+tur`; add `+ara` for Arabic forms — slower). `ANTHROPIC_API_KEY` and `SCAN_AI_MODEL` for the optional AI reading.
- `APP_URL`: the public address, used for links in e-mails and the webhook address shown in settings.

---

## Useful scripts

| Command | What it does |
|---|---|
| `npm run dev:backend` / `npm run dev:frontend` | Development servers |
| `npm run build` | Builds the backend bundle (`apps/backend/dist`) and the frontend (`apps/frontend/dist`) |
| `npm start` | Runs the production server |
| `npm test` | API test suite |
| `npm run typecheck` | Type-checks the backend and frontend |
| `npm run db:migrate` | Applies migrations (`prisma migrate deploy`) |
| `npm run db:seed` | Loads or updates the reference data |
| `npm run setup:admin` | Creates an administrator account interactively |

---

## Documentation

- [Architecture](docs/architecture/overview.md)
- [Database](docs/database/schema.md)
- [API endpoints](docs/api/endpoints.md)
- [Security & privacy](docs/security/security.md)
- [Implementation checklist and known limitations](docs/IMPLEMENTATION_CHECKLIST.md)
- [Guide du coordinateur (FR)](docs/guide-coordinateur.md)
