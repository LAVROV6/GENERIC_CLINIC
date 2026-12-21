# API endpoints

All endpoints are under `/api`. Every request except login needs the session cookie. State-changing requests also need the header `X-Requested-With: ivf-app`. Errors are returned as `{ error: code, message?, details?, issues? }`; status 422 is used for validation errors.

## Auth
| Method | Path | Notes |
|---|---|---|
| POST | /auth/login | `{email, password}`. Rate-limited; the account locks after 5 failures. |
| POST | /auth/logout | Revokes the session |
| GET/PATCH | /auth/me | Current user and permissions; PATCH sets `interfaceLanguage` |
| POST | /auth/change-password | Revokes the user's other sessions |
| POST | /auth/login/mfa | `{mfaToken, code}` after `/auth/login` answered `{mfaRequired, mfaToken}`. Accepts a TOTP code or a recovery code |
| POST | /auth/mfa/setup, /auth/mfa/enable, /auth/mfa/disable | Setup returns `{secret, otpauthUrl}`; enable `{code}` returns 8 recovery codes; disable needs a code |
| POST/DELETE | /auth/calendar-token | Creates (or rotates) / revokes the private calendar link. POST returns `{path}` once |

## Clients
| Method | Path | Permission |
|---|---|---|
| GET | /clients?q&status&stage&language&countryId&treatmentTypeId&archived&from&to&page&pageSize&sort&dir | clients:read |
| POST | /clients | clients:write. Returns 409 `possible_duplicate` with candidates unless `confirmDuplicate: true` |
| POST | /clients/check-duplicates | clients:read |
| GET/PATCH | /clients/:id | Full profile with readiness |
| POST | /clients/:id/archive, /unarchive | clients:archive |
| GET | /clients/:id/readiness | |
| POST | /clients/:id/journey | `{stage, note}`. Any stage can be set |
| GET/POST | /clients/:id/clinical-notes | clinical:read / clinical:write |
| POST | /clients/:id/checklist | tasks:write. Applies the pathway checklist (no duplicates). Returns `{created}` |
| POST/DELETE | /clients/:id/partner | clients:write. `{partnerId}`; links both records |
| POST | /clients/:id/partner/copy-travel | travel:write. `{flights, accommodation, transfers}` booleans |
| GET/POST | /clients/:id/quotes; PATCH /:quoteId; POST /:quoteId/invoice; GET /:quoteId/pdf | payments:read / payments:write |

## Client sub-resources (all scoped to `:clientId`)
`/clients/:clientId/{treatments | flights | accommodation | transfers | payments}`: GET, POST, PATCH `/:id`, DELETE `/:id`
`/clients/:clientId/documents`: POST (multipart: `file`, `category`, `isConfidential`, `notes`)
`/clients/:clientId/communications`: POST, PATCH `/:id` (`followUpDone`)
`/clients/:clientId/passport`: GET (clients:read; number decrypted), PUT (clients:write; full replace, `passportSchema`), DELETE

## Scans (documents:write; confidential scans also need documents:confidential)
| Method | Path | Notes |
|---|---|---|
| POST | /scans | multipart: `file`, `kind` (PATIENT_FORM / PASSPORT / MEDICAL), `clientId?`, `isConfidential?`. Returns 201 with `status: PROCESSING`; extraction runs in the background |
| GET | /scans[?status=all&clientId] | Default: PROCESSING, READY and FAILED scans |
| GET | /scans/:id | Scan + `result` (extracted fields with confidence, MRZ checks, warnings, recognised text) + `matches` (possible existing clients) |
| GET | /scans/:id/file | The scanned file (inline, sandboxed) |
| POST | /scans/:id/retry | Read again |
| POST | /scans/:id/apply | `{clientId \| newClient, clientUpdate?, passport?, document: {category, notes?, isConfidential?}}`. Creates/updates the client, saves the passport, files the scan as a Document — in one transaction. 409 `possible_duplicate` for a new client unless `newClient.confirmDuplicate`. Needs clients:write when client or passport fields are saved |
| DELETE | /scans/:id | Discard: the file is deleted immediately |

## Appointments
| Method | Path | Notes |
|---|---|---|
| GET | /appointments?from&to&status&doctorId&locationId&clientId&q | Calendar and list |
| GET | /appointments/:id | Includes history |
| POST | /appointments | Status can only be REQUESTED or PENDING_CONFIRMATION. Returns 409 `appointment_conflict` on a clash |
| PATCH | /appointments/:id | Details. Re-checks conflicts if the doctor or room changes |
| POST | /appointments/:id/reschedule | `{startAt, durationMinutes?, note?}`. Sets status to RESCHEDULED |
| POST | /appointments/:id/status | `{status, note?}` |

## Other
| Path | Notes |
|---|---|
| GET /travel/flights, /travel/accommodation, /travel/transfers | Clinic-wide travel lists |
| GET /treatments | All client treatments |
| GET /documents, GET /documents/:id/download[?inline=1], PATCH /documents/:id, POST /documents/:id/replace, DELETE /documents/:id (archive) | Never served from a public URL |
| GET /tasks/pending-actions[?clientId], GET/POST /tasks, PATCH /tasks/:id | |
| GET /communications[?followUp=open&channel], GET /communications/render?clientId&templateId | The render endpoint returns the filled text plus WhatsApp and mailto links |
| GET /dashboard | Statistics and lists |
| GET /reports/clients/:id/pdf?language&template | template = itinerary, internal or appointments |
| POST /reports/pdf/bulk | `{clientIds? , all?, language, template}`. Returns a ZIP |
| POST /reports/excel | `{clientIds? , filters?, scope, language}`. Returns an .xlsx |
| GET /imports/template, POST /imports/preview, POST /imports/:id/remap, POST /imports/:id/commit | Excel import (import:run) |
| GET /settings/countries, /settings/system; PUT /settings/system/clinic, /settings/system/readiness | |
| GET/PUT /settings/system/scanning | `{aiEnabled, retentionDays}` (PUT: settings:manage) |
| /settings/{treatment-types, doctors, locations, templates} | GET, POST, PATCH. Writes need settings:manage |
| GET/PUT /settings/notifications | Current user |
| GET /users/staff, GET/POST/PATCH /users | users:manage |
| GET /audit | audit:read |
| GET /travel/driver-sheet?date&language, GET /travel/driver-sheet.pdf | travel:read. Date in clinic time, default tomorrow |
| GET /dashboard/sources?from&to | Enquiries and conversions per source |
| POST /communications/whatsapp/send | `{clientId, body, category}`. Needs WhatsApp Business configured |
| GET/PUT /settings/system/security, /settings/system/checklists, /settings/system/reminders | Writes need settings:manage |
| GET /settings/integrations, POST /settings/integrations/test-email, POST /settings/notifications/run, GET /settings/notification-log | Admin |
| POST /users/:id/reset-mfa | users:manage |
| GET /gdpr/clients/:id/export, POST /gdpr/clients/:id/anonymise `{confirmReference}`, GET/PUT /gdpr/retention | gdpr:manage |
| GET /calendar/:token.ics | No session; the token is the credential. Rate-limited |
| POST /public/enquiries | No session; `X-Webhook-Secret` header (or `?secret=`). Flat JSON or Fillout `{submission}` |
| GET/POST /public/whatsapp/webhook | Meta verification and signed events |
| GET /health | No authentication |
