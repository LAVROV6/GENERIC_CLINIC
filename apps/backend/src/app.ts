import express, { Router } from 'express';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import path from 'node:path';
import fs from 'node:fs';
import { config } from './config';
import { errorHandler } from './common/errors';
import { csrfGuard, requireAuth } from './auth/middleware';
import { authRouter } from './auth/auth.routes';
import { usersRouter } from './users/users.routes';
import { settingsRouter } from './settings/settings.routes';
import { clientsRouter } from './clients/clients.routes';
import { clientTreatmentsRouter, treatmentsRouter } from './treatments/treatments.routes';
import { appointmentsRouter } from './appointments/appointments.routes';
import { accommodationRouter, flightsRouter, transfersRouter, travelRouter } from './flights/travel.routes';
import { paymentsRouter } from './payments/payments.routes';
import { clientDocumentsRouter, documentsRouter } from './documents/documents.routes';
import { tasksRouter } from './tasks/tasks.routes';
import { clientCommunicationsRouter, communicationsRouter } from './communications/communications.routes';
import { dashboardRouter } from './dashboard/dashboard.routes';
import { auditRouter } from './audit/audit.routes';
import { reportsRouter } from './reports/reports.routes';
import { importRouter } from './exports/import.routes';
import { prisma } from './db';
import { enforceMfa } from './auth/middleware';
import { quotesRouter } from './quotes/quotes.routes';
import { calendarPublicRouter, calendarTokenRouter } from './calendar/ics';
import { gdprRouter } from './gdpr/gdpr.routes';
import { publicRouter } from './public/public.routes';
import { announceWrites, eventsRouter } from './events/events';
import { scansRouter } from './scans/scans.routes';
import { clientPassportRouter } from './clients/passport';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (config.TRUST_PROXY) app.set('trust proxy', config.TRUST_PROXY);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          styleSrc: ["'self'", "'unsafe-inline'"],
          frameSrc: ["'self'", 'blob:'],
          objectSrc: ["'self'", 'blob:'],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  // rawBody is kept for webhook signature checks (WhatsApp).
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { (req as unknown as { rawBody: Buffer }).rawBody = buf; } }));
  app.use(cookieParser());
  if (!config.isProd) {
    // Vite dev server runs on another port in development.
    app.use((req, res, next) => {
      res.setHeader('Access-Control-Allow-Origin', config.CORS_ORIGIN);
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-Requested-With');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      if (req.method === 'OPTIONS') return res.status(204).end();
      next();
    });
  }

  app.get('/api/health', async (_req, res) => {
    await prisma.$queryRaw`SELECT 1`;
    res.json({ ok: true });
  });

  // Unauthenticated endpoints, each with its own protection (shared secret, signature, unguessable token).
  app.use('/api', announceWrites);
  app.use('/api/public', publicRouter);
  app.use('/api/calendar', calendarPublicRouter);

  const api = Router();
  api.use(rateLimit({ windowMs: 60_000, limit: config.NODE_ENV === 'test' ? 100_000 : 600, standardHeaders: 'draft-7', legacyHeaders: false }));
  api.use(csrfGuard);
  api.use('/auth', authRouter);
  api.use('/auth/calendar-token', calendarTokenRouter);
  api.use(requireAuth);
  api.use(enforceMfa);
  api.use('/users', usersRouter);
  api.use('/settings', settingsRouter);
  api.use('/clients', clientsRouter, quotesRouter, clientTreatmentsRouter, flightsRouter, accommodationRouter, transfersRouter, paymentsRouter, clientDocumentsRouter, clientCommunicationsRouter, clientPassportRouter);
  api.use('/scans', scansRouter);
  api.use('/treatments', treatmentsRouter);
  api.use('/appointments', appointmentsRouter);
  api.use('/travel', travelRouter);
  api.use('/documents', documentsRouter);
  api.use('/tasks', tasksRouter);
  api.use('/communications', communicationsRouter);
  api.use('/dashboard', dashboardRouter);
  api.use('/audit', auditRouter);
  api.use('/reports', reportsRouter);
  api.use('/imports', importRouter);
  api.use('/gdpr', gdprRouter);
  api.use('/events', eventsRouter);
  app.use('/api', api);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not_found' }));

  // In production the backend also serves the built frontend.
  const web = path.resolve(process.cwd(), process.env.FRONTEND_DIST ?? 'apps/frontend/dist');
  if (fs.existsSync(path.join(web, 'index.html'))) {
    app.use(express.static(web, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(web, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
