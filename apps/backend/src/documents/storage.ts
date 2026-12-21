import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { config } from '../config';
import { decryptBuffer, encryptBuffer } from '../common/crypto';

/** Files are stored outside the web root, encrypted (AES-256-GCM) and named by random id. */
export async function saveEncrypted(buf: Buffer): Promise<string> {
  const now = new Date();
  const key = `${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.bin`;
  const full = path.join(config.storageDir, key);
  await fs.mkdir(path.dirname(full), { recursive: true, mode: 0o700 });
  await fs.writeFile(full, encryptBuffer(buf), { mode: 0o600 });
  return key;
}

export async function readDecrypted(storageKey: string): Promise<Buffer> {
  const full = path.resolve(config.storageDir, storageKey);
  if (!full.startsWith(config.storageDir + path.sep)) throw new Error('invalid storage key');
  return decryptBuffer(await fs.readFile(full));
}

const SIGNATURES: { mime: string; ext: string[]; test: (b: Buffer) => boolean }[] = [
  { mime: 'application/pdf', ext: ['.pdf'], test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/jpeg', ext: ['.jpg', '.jpeg'], test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/png', ext: ['.png'], test: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
];

/** Validates by file content (magic bytes) AND extension; never trusts the client's MIME type. */
export function detectAllowedType(buf: Buffer, originalName: string): string | null {
  const ext = path.extname(originalName).toLowerCase();
  const sig = SIGNATURES.find((s) => s.test(buf));
  if (!sig || !sig.ext.includes(ext)) return null;
  return sig.mime;
}

/** Keeps a safe display name (no path parts / control chars). */
export function safeFileName(name: string): string {
  const base = path.basename(name).replace(/[\u0000-\u001f\u007f"\\/]/g, '_').trim();
  return base.slice(0, 180) || 'document';
}
