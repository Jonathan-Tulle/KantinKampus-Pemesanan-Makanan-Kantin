import { randomUUID } from "node:crypto";
import type { NextFunction, Request, Response } from "express";

export const CORRELATION_HEADER = "x-correlation-id";

export function correlationMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header(CORRELATION_HEADER)?.trim();
  const correlationId = incoming && incoming.length > 0 ? incoming : randomUUID();

  res.locals.correlationId = correlationId;
  res.setHeader("X-Correlation-ID", correlationId);
  next();
}
