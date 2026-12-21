import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';

// Load the nearest .env (apps/backend/.env or the repository root .env). Real env vars always win.
const envFile = ['.env', '../.env', '../../.env'].map((p) => path.resolve(process.cwd(), p)).find((p) => fs.existsSync(p));
if (envFile) dotenv.config({ path: envFile });
import { z } from 'zod';

// On/off settings: .env.example documents 1/0; true/false also accepted.
const flag = (dflt: 'true' | 'false') => z.enum(['true', 'false', '1', '0']).default(dflt).transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  DATABASE_URL: z.string().min(1),
  /** ≥32 random characters. Signs session tokens. */
  JWT_SECRET: z.string().min(32),
  /** 64 hex characters (32 bytes). Encrypts uploaded files and clinical notes at rest. */
  ENCRYPTION_KEY: z.string().regex(/^[0-9a-fA-F]{64}$/, 'ENCRYPTION_KEY must be 64 hex characters'),
  SESSION_TTL_HOURS: z.coerce.number().min(1).max(72).default(10),
  SESSION_IDLE_MINUTES: z.coerce.number().min(5).max(24 * 60).default(60),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  STORAGE_DIR: z.string().default('./storage'),
  MAX_UPLOAD_MB: z.coerce.number().min(1).max(50).default(15),
  TRUST_PROXY: z.coerce.number().default(0),
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === undefined ? undefined : v === 'true')),
  /** Optional path to the clinic logo (PNG/JPG) printed on PDFs. */
  CLINIC_LOGO_PATH: z.string().optional(),
  PDF_FONT_DIR: z.string().optional(),
  /** Public URL of the app (used in calendar links and e-mails), e.g. https://coordination.example.com */
  APP_URL: z.string().url().optional(),
  // ── E-mail (optional): smtp(s)://user:password@host:port ──
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().optional(),
  // ── WhatsApp Business Cloud API (optional) ──
  WHATSAPP_TOKEN: z.string().optional(),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional(),
  WHATSAPP_APP_SECRET: z.string().optional(),
  WHATSAPP_VERIFY_TOKEN: z.string().optional(),
  WHATSAPP_API_VERSION: z.string().default('v21.0'),
  /** Log incoming WhatsApp messages from known clients into their communication history. */
  WHATSAPP_LOG_INBOUND: flag('false'),
  // ── Website enquiry webhook (optional) ──
  ENQUIRY_WEBHOOK_SECRET: z.string().min(24).optional(),
  // ── Scanning (extracting details from uploaded scans) ──
  /** Tesseract languages for local OCR, joined with '+'. Installed: eng, fra, tur, ara. */
  SCAN_OCR_LANGS: z.string().regex(/^(eng|fra|tur|ara)(\+(eng|fra|tur|ara))*$/, 'SCAN_OCR_LANGS: eng, fra, tur, ara joined with +').default('eng+fra+tur'),
  /** Optional: Anthropic API key for AI extraction. Only used when an admin also turns it on in Settings. */
  ANTHROPIC_API_KEY: z.string().optional(),
  SCAN_AI_MODEL: z.string().default('claude-sonnet-5-5'),
  /** Background jobs (daily digest, flight reminders). Set to false to disable. */
  SCHEDULER_ENABLED: flag('true'),
});

// A blank line such as `APP_URL=` means "not set" (as .env.example says), not an empty value to validate.
const parsed = schema.safeParse(Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== '')));
if (!parsed.success) {
  // eslint-disable-next-line no-console
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Invalid environment configuration');
}

export const config = {
  ...parsed.data,
  isProd: parsed.data.NODE_ENV === 'production',
  storageDir: path.resolve(parsed.data.STORAGE_DIR),
  cookieSecure: parsed.data.COOKIE_SECURE ?? parsed.data.NODE_ENV === 'production',
};
