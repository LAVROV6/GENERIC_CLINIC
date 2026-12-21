import crypto from 'node:crypto';
import { toE164 } from '@ivf/shared';
import { config } from '../config';

/** WhatsApp Business Cloud API (Meta). Configured with WHATSAPP_TOKEN + WHATSAPP_PHONE_NUMBER_ID. */
export const whatsappConfigured = () => !!(config.WHATSAPP_TOKEN && config.WHATSAPP_PHONE_NUMBER_ID);

export class WhatsAppError extends Error {
  constructor(public code: string, message: string, public providerCode?: number) { super(message); }
}

type Fetch = typeof fetch;
let fetchImpl: Fetch = (...a) => fetch(...a);
export const setWhatsAppFetch = (f: Fetch) => { fetchImpl = f; };

async function post(body: object): Promise<string> {
  if (!whatsappConfigured()) throw new WhatsAppError('whatsapp_not_configured', 'WhatsApp is not configured');
  const url = `https://graph.facebook.com/${config.WHATSAPP_API_VERSION}/${config.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', ...body }),
  });
  const data = (await res.json().catch(() => ({}))) as { messages?: { id: string }[]; error?: { code?: number; message?: string } };
  if (!res.ok || !data.messages?.[0]?.id) {
    // 131047 = more than 24 h since the client last wrote: only an approved template can be sent.
    const code = data.error?.code === 131047 ? 'whatsapp_window_closed' : 'whatsapp_send_failed';
    throw new WhatsAppError(code, data.error?.message ?? `HTTP ${res.status}`, data.error?.code);
  }
  return data.messages[0].id;
}

const to = (phone: string) => {
  const e164 = toE164(phone);
  if (!e164) throw new WhatsAppError('invalid_phone', 'Invalid phone number');
  return e164.replace('+', '');
};

/** Free text: only delivered inside the 24-hour customer-service window. */
export const sendWhatsAppText = (phone: string, body: string) =>
  post({ to: to(phone), type: 'text', text: { preview_url: false, body } });

/** Pre-approved template (works any time). Parameters fill {{1}}, {{2}}… in the template body. */
export const sendWhatsAppTemplate = (phone: string, name: string, languageCode: string, params: string[]) =>
  post({
    to: to(phone),
    type: 'template',
    template: { name, language: { code: languageCode }, components: params.length ? [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text })) }] : [] },
  });

/** Verifies Meta's X-Hub-Signature-256 header against the raw request body. */
export function verifyWebhookSignature(raw: Buffer | undefined, header: string | undefined): boolean {
  if (!config.WHATSAPP_APP_SECRET || !raw || !header?.startsWith('sha256=')) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', config.WHATSAPP_APP_SECRET).update(raw).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
