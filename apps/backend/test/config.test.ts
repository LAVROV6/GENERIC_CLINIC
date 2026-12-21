import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

// Loads config.ts in a fresh process with the given env vars; returns the parsed optional settings.
const load = (env: Record<string, string>) => JSON.parse(execFileSync('npx', ['tsx', '-e',
  'import("./src/config.ts").then(({ config: c }) => console.log(JSON.stringify([c.APP_URL ?? null, c.SCHEDULER_ENABLED, c.WHATSAPP_LOG_INBOUND])))'],
  { env: { ...process.env, ...env }, encoding: 'utf8' }).trim().split('\n').pop()!);

describe('environment config', () => {
  it('accepts the .env.example optional block as written (blank values and 1/0 flags)', () => {
    expect(load({ APP_URL: '', SMTP_URL: '', ENQUIRY_WEBHOOK_SECRET: '', SCHEDULER_ENABLED: '0', WHATSAPP_LOG_INBOUND: '1' })).toEqual([null, false, true]);
  });
  it('still accepts true/false flags', () => {
    expect(load({ SCHEDULER_ENABLED: 'true', WHATSAPP_LOG_INBOUND: 'false' }).slice(1)).toEqual([true, false]);
  });
});
