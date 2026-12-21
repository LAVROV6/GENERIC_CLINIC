import type { NextFunction, Request, Response, RequestHandler } from 'express';
import { ZodError, type ZodTypeAny, type z } from 'zod';

export class HttpError extends Error {
  constructor(
    public status: number,
    public code: string,
    message?: string,
    public details?: unknown,
  ) {
    super(message ?? code);
  }
}
export const notFound = (what = 'resource') => new HttpError(404, 'not_found', `${what} not found`);
export const forbidden = () => new HttpError(403, 'forbidden', 'You do not have permission for this action');
export const conflict = (code: string, details?: unknown) => new HttpError(409, code, code, details);
export const badRequest = (code: string, details?: unknown) => new HttpError(400, code, code, details);

/** Wraps async route handlers so rejections reach the error middleware. */
export const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function parse<S extends ZodTypeAny>(schema: S, data: unknown): z.output<S> {
  return schema.parse(data);
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(422).json({
      error: 'validation_error',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), code: i.code, message: i.message })),
    });
  }
  if (err instanceof HttpError) {
    return res.status(err.status).json({ error: err.code, message: err.message, details: err.details });
  }
  const anyErr = err as { code?: string; status?: number; type?: string; name?: string };
  if (anyErr?.code === 'P2025') return res.status(404).json({ error: 'not_found', message: 'record not found' });
  if (anyErr?.code === 'P2002') return res.status(409).json({ error: 'unique_violation' });
  if (anyErr?.code === 'P2003') return res.status(400).json({ error: 'invalid_reference' });
  if (anyErr?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'file_too_large' });
  if (anyErr?.type === 'entity.too.large') return res.status(413).json({ error: 'payload_too_large' });
  if (anyErr?.type === 'entity.parse.failed') return res.status(400).json({ error: 'invalid_json' });
  // eslint-disable-next-line no-console
  console.error(err);
  return res.status(500).json({ error: 'internal_error' });
}
