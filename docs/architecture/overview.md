# Architecture

## Overview
A **modular monolith**: a single Express API and a single React single-page app, with code shared between them through `packages/shared`. There are no microservices. In production, one Node process serves both the API (`/api/*`) and the built frontend.

```
Browser (React SPA, FR / AR-RTL / EN)
   │  same-origin fetch, httpOnly session cookie, X-Requested-With header
   ▼
Express API ── helmet, rate limiting, CSRF guard, requireAuth, requirePermission
   │   modules: auth · users · settings · clients · treatments · appointments · flights/travel
   │            documents · tasks (pending actions) · communications · payments · dashboard
   │            reports (PDF/ZIP) · exports (Excel export/import) · audit
   ├── Prisma 7 + pg adapter ──► PostgreSQL
   └── Encrypted file store (AES-256-GCM) ──► STORAGE_DIR (outside the web root)
```

## Key design decisions
- **Coordinator-operated.** Clients have no accounts. Every record is entered manually, and there are no airline or hotel integrations.
- **One validation source.** The Zod schemas in `packages/shared` validate API input and also type the frontend forms.
- **Nested, client-scoped resources** (`/clients/:clientId/flights/:id`, and so on). Every query filters by `clientId`, so one client's data can't be reached through another client's URL.
- **Pending actions are computed, not stored.** `tasks/pending.service.ts` derives them live from the data, so they disappear as soon as the coordinator records the missing confirmation, booking or document. Manual tasks are stored separately in `tasks`.
- **Readiness is a pure function** (`packages/shared/src/readiness.ts`), configured in settings. It is labelled everywhere as *logistics readiness, not clinical clearance*.
- **Appointment conflicts** are checked inside a transaction under PostgreSQL advisory locks, one per doctor and one per exclusive room. Two simultaneous bookings for the same slot can't both succeed.
- **Client references** (`IVF-YYYY-NNNN`) are allocated under an advisory lock.
- **Arabic PDFs.** fontkit shapes each Arabic word, and `reports/bidi.ts` reorders the words with the Unicode Bidi Algorithm (rule L2) before PDFKit lays them out.
- **WhatsApp.** The app builds `wa.me` click-to-chat links and filled templates. It never sends anything automatically. To add the WhatsApp Business API later, put a sender service behind `communications/` that writes to `communication_logs`. The data model already records the channel, language, category and follow-up of each message.

## Frontend structure
- `pages/`: one component per sidebar entry, plus `ClientDetailPage` with tabs
- `features/`: the client form (with duplicate warnings), the record forms (appointment, flight, accommodation, transfer, document, task, communication, payment, template message), and the journey and readiness widgets
- `components/`: UI primitives (buttons, fields, modal, tabs, badges, toasts), the searchable country selector, the international phone input and the client picker
- `i18n/`: i18next, with `fr.ts` as the typed source and `en.ts`/`ar.ts` required to match its shape. Arabic sets `<html dir="rtl">`, and Tailwind logical properties (`ms-`, `pe-`, `start-`, `end-`) mirror the layout.
- **Times** are always shown and entered in **clinic time (`Asia/Nicosia`, from `CLINIC_TIMEZONE` in packages/shared)**, whatever the computer's time zone.
