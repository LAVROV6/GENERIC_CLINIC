import crypto from 'node:crypto';
import { config } from '../config';

const key = () => Buffer.from(config.ENCRYPTION_KEY, 'hex');

/** AES-256-GCM. Output layout: [12-byte IV][16-byte tag][ciphertext]. */
export function encryptBuffer(plain: Buffer): Buffer {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), enc]);
}

export function decryptBuffer(data: Buffer): Buffer {
  const iv = data.subarray(0, 12);
  const tag = data.subarray(12, 28);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]);
}

export const encryptText = (s: string) => encryptBuffer(Buffer.from(s, 'utf8')).toString('base64');
export const decryptText = (s: string) => decryptBuffer(Buffer.from(s, 'base64')).toString('utf8');
export const sha256 = (b: Buffer) => crypto.createHash('sha256').update(b).digest('hex');
