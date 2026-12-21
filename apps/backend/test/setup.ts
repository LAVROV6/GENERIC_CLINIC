import os from 'node:os';
import path from 'node:path';

process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:devpass@localhost:5432/ivf_test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1234';
process.env.ENCRYPTION_KEY = 'a'.repeat(64);
process.env.STORAGE_DIR = path.join(os.tmpdir(), 'ivf-test-storage');
// Integrations are switched on with dummy credentials; network calls are replaced in the tests.
process.env.ENQUIRY_WEBHOOK_SECRET = 'test-enquiry-secret-0123456789abcdef';
process.env.WHATSAPP_TOKEN = 'test-token';
process.env.WHATSAPP_PHONE_NUMBER_ID = '123456';
process.env.WHATSAPP_APP_SECRET = 'test-app-secret';
process.env.WHATSAPP_VERIFY_TOKEN = 'verify-me';
process.env.WHATSAPP_LOG_INBOUND = 'true';
process.env.SMTP_URL = 'smtp://localhost:2525';
process.env.MAIL_FROM = 'IVF Coordination <noreply@test.local>';
process.env.ANTHROPIC_API_KEY = 'test-anthropic-key'; // AI extraction stays off until enabled in Settings; fetch is mocked
