import nodemailer, { type Transporter } from 'nodemailer';
import { config } from '../config';

let transport: Transporter | null = null;
export const emailConfigured = () => !!(config.SMTP_URL && config.MAIL_FROM);

export async function sendEmail(to: string, subject: string, text: string, html?: string) {
  if (!emailConfigured()) throw new Error('email_not_configured');
  transport ??= nodemailer.createTransport(config.SMTP_URL!);
  const info = await transport.sendMail({ from: config.MAIL_FROM, to, subject, text, html });
  return info.messageId as string;
}

/** Test hook: replace the transport (e.g. nodemailer jsonTransport). */
export const setTransport = (t: Transporter | null) => { transport = t; };
