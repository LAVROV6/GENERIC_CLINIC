import fs from 'node:fs/promises';
import path from 'node:path';
import type { ScanResult } from '@ivf/shared';
import { config } from '../config';
import { decryptText, encryptText } from '../common/crypto';
import { prisma } from '../db';
import { broadcastChange } from '../events/events';
import { readDecrypted } from '../documents/storage';
import { getScanSettings } from './ai';
import { extractDetails } from './extract';

const running = new Map<string, Promise<void>>();

/** Extracts the details of one scan in the background; the result is stored encrypted. */
export function queueScan(id: string): Promise<void> {
  const existing = running.get(id);
  if (existing) return existing;
  const job = processScan(id).finally(() => running.delete(id));
  running.set(id, job);
  return job;
}

/** Resolves once every queued extraction has finished (used by tests and on shutdown). */
export async function scansIdle() {
  while (running.size) await Promise.allSettled([...running.values()]);
}

async function processScan(id: string) {
  const scan = await prisma.documentScan.findUnique({ where: { id } });
  if (!scan || scan.status !== 'PROCESSING') return;
  try {
    const [buf, countries] = await Promise.all([
      readDecrypted(scan.storageKey),
      prisma.country.findMany({ select: { iso2: true, nameFr: true, nameEn: true, nameAr: true } }),
    ]);
    const result = await extractDetails(scan.kind, buf, scan.mimeType, countries);
    await prisma.documentScan.updateMany({
      where: { id, status: 'PROCESSING' },
      data: { status: 'READY', engine: result.engine, resultEncrypted: encryptText(JSON.stringify(result)), error: null },
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error('[scan]', id, e);
    await prisma.documentScan.updateMany({ where: { id, status: 'PROCESSING' }, data: { status: 'FAILED', error: 'extraction_failed' } });
  }
  broadcastChange();
}

export function readResult(resultEncrypted: string | null): ScanResult | null {
  if (!resultEncrypted) return null;
  try {
    return JSON.parse(decryptText(resultEncrypted)) as ScanResult;
  } catch {
    return null;
  }
}

export const removeFile = (storageKey: string) => fs.rm(path.join(config.storageDir, storageKey), { force: true });

/** After a restart, extractions that were running are started again. */
export async function resumeScans() {
  const stuck = await prisma.documentScan.findMany({ where: { status: 'PROCESSING' }, select: { id: true } });
  for (const s of stuck) void queueScan(s.id);
}

/**
 * Unreviewed scans are not kept forever: after the retention period (Settings → Scanning) they are
 * discarded and their files deleted. Applied scans are untouched — their file now belongs to the client's documents.
 */
export async function cleanupScans(now = new Date()) {
  const { retentionDays } = await getScanSettings();
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
  const old = await prisma.documentScan.findMany({
    where: { status: { in: ['READY', 'FAILED'] }, createdAt: { lt: cutoff } },
    select: { id: true, storageKey: true },
  });
  for (const s of old) {
    await prisma.documentScan.update({ where: { id: s.id }, data: { status: 'DISCARDED', resultEncrypted: null } });
    await removeFile(s.storageKey);
  }
  return { discarded: old.length };
}
