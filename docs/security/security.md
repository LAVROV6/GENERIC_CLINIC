# Security & privacy

This application handles **sensitive, reproductive-health-related administrative data**. The measures below reduce risk. **Implementing them does not make the clinic legally compliant.** Before going live, the clinic must assess its obligations with qualified advice: GDPR (Cyprus is in the EU), Cypriot health-data law, data-processing agreements, the lawful basis for processing, retention periods, and handling of data-subject requests.

## Implemented
- **Authentication:** Argon2id (OWASP parameters). Accounts lock for 15 minutes after 5 failures. Login is rate-limited, and the same generic error is returned whether the account exists or not.
- **Sessions:** a signed JWT that refers to a server-side session row. The cookie is httpOnly, SameSite=Strict, and Secure in production. Sessions have an absolute lifetime (`SESSION_TTL_HOURS`) and an idle timeout (`SESSION_IDLE_MINUTES`), and are revoked on logout, password change and deactivation.
- **CSRF:** SameSite=Strict cookies, plus a custom header required on every state-changing request.
- **RBAC:** four roles and 24 permissions, checked on every endpoint. Clinical notes and confidential documents need their own permissions.
- **Isolation between clients:** sub-resources are always queried with their `clientId`. Linked documents must belong to the same client.
- **Encryption at rest:** uploaded files and clinical notes are encrypted with **AES-256-GCM** using `ENCRYPTION_KEY`. Files are stored outside the web root under random names. Also enable disk or volume encryption on the database and backup storage; the hosting provider or OS handles that.
- **Uploads:** PDF, JPG and PNG only. The type is checked from the file's **magic bytes and its extension**, and the declared MIME type is ignored. There is a size limit, and file names are sanitised. Downloads are sent with `Content-Disposition`, `nosniff`, a sandboxed CSP and `no-store`.
- **HTTP headers:** helmet with a strict CSP and HSTS (set by Caddy). Over 1 MB JSON bodies are rejected.
- **Validation:** Zod on every input. Prisma parameterises every query.
- **Audit log:** logins (including failures), every create, update, archive and status change, client views, document downloads, exports, imports and clinical-note access. Each entry records the user, IP and user agent. Changed field *names* are stored, never sensitive values.
- **Exports** need `reports:export`. Client itineraries leave out internal notes, payments, clinical data and confidential or consent documents. Payment data appears only for users with `payments:read`.
- **Two-factor authentication (TOTP, RFC 6238):** optional per user, or required for everyone by an admin (an admin must enable it on their own account first). The secret is encrypted with `ENCRYPTION_KEY`; 8 one-time recovery codes are stored as Argon2id hashes. Wrong codes count towards the account lockout. Admins can reset a user's 2FA, which also ends that user's sessions.
- **Calendar feed:** a random token per user, stored only as a SHA-256 hash, revocable and rotatable. Events show the client reference and appointment type, never names. The feed stops working when the user is deactivated or loses `appointments:read`.
- **Public endpoints** (`/api/public/*`): the website form needs a shared secret (constant-time compare, rate-limited); WhatsApp webhooks are verified with the HMAC-SHA256 app-secret signature. Inbound WhatsApp messages are only logged for numbers that match an existing client.
- **Automatic messages** go only to clients whose file records consent (`consentAutoMessages`). Each reminder is sent at most once (unique key) and logged.
- **GDPR tools** (`gdpr:manage`, admin only): export of a client's data as a ZIP (JSON + decrypted documents), anonymisation (names, contact details, documents, clinical notes, messages and tasks deleted; anonymous statistics kept), and a retention review list. Both actions are audited. Anonymisation cannot be undone.
- **Scans & passports:** scanned files are stored like documents (encrypted, random names). Text extracted from a scan is encrypted (AES-256-GCM) while it waits for review and deleted once the scan is filed or discarded; unreviewed scans are discarded and their files deleted after the retention period set under *Numérisation* (default 30 days). Passport numbers are encrypted at rest, masked in the interface and never written to the audit log. OCR runs locally: no scan leaves the server unless an admin switches on AI reading (`ANTHROPIC_API_KEY` must also be set). Medical scans are only read for the patient's identity and the document's date/title. Anonymisation deletes the passport and every scan.
- **Secrets:** nothing is hard-coded. The first administrator is created by an interactive script, and `.env` is git-ignored.

## Operations checklist
- [ ] Run behind HTTPS only. The included Caddy service handles certificates.
- [ ] Generate a strong `JWT_SECRET` and `ENCRYPTION_KEY`, and store them in a password manager or secrets vault.
- [ ] Schedule `scripts/backup.sh` (daily), copy the archives off the server to encrypted storage, and **test a restore** every quarter.
- [ ] Turn on disk encryption for the server and database volumes.
- [ ] Give each coordinator their own account, and deactivate accounts as soon as someone leaves.
- [ ] Review the audit log regularly.
- [ ] Keep dependencies up to date (`npm audit`) and apply OS updates.
- [ ] Define a data-retention policy, set it under Settings → Security · GDPR, and review the list regularly.
- [ ] Consider requiring 2FA for every account.
- [ ] Keep the webhook and WhatsApp secrets out of the repository, and rotate them if they leak.
- [ ] Before switching on AI reading of scans: data processing agreement with Anthropic, privacy notice updated, and a decision on which scan types may be sent.

## Not implemented (by design or out of scope)
- Private WhatsApp conversations are never imported; only messages received through the clinic's WhatsApp Business number, from known clients, can be logged.
- Automatic deletion of client records. Records past the retention period are listed for an admin to review; nothing is deleted on a timer. (The one exception is *unreviewed* scans, which are discarded after the scanning retention period because they were never filed to a client.)
- Field-level encryption of every column. Only documents and clinical notes are encrypted at application level; everything else relies on database and disk encryption.
