import { createApp } from './app';
import { config } from './config';
import { prisma } from './db';
import { startScheduler } from './notifications/jobs';
import { resumeScans } from './scans/scans.service';
import { shutdownOcr } from './scans/ocr';

const app = createApp();
startScheduler();
void resumeScans().catch((e) => console.error('[scan] resume failed', e));
const server = app.listen(config.PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`IVF coordination API listening on :${config.PORT} (${config.NODE_ENV})`);
});

const shutdown = async () => {
  server.close();
  await shutdownOcr();
  await prisma.$disconnect();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
