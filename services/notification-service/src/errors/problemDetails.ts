import type { NextFunction, Request, Response } from "express";
import { logger } from "../observability/logger";

const ERROR_BASE_URI = "https://kantinkampus.local/errors";

export interface ProblemDetailsBody {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  correlation_id?: string;
}

export class ProblemError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly title: string;
  public readonly detail: string;

  constructor(status: number, code: string, title: string, detail: string) {
    super(detail);
    this.name = "ProblemError";
    this.status = status;
    this.code = code;
    this.title = title;
    this.detail = detail;
  }
}

export function buildProblemBody(
  req: Request,
  status: number,
  code: string,
  title: string,
  detail: string,
  correlationId?: string
): ProblemDetailsBody {
  const body: ProblemDetailsBody = {
    type: `${ERROR_BASE_URI}/${code}`,
    title,
    status,
    detail,
    instance: req.originalUrl || req.path,
  };
  if (correlationId) {
    body.correlation_id = correlationId;
  }
  return body;
}

export function sendProblem(
  req: Request,
  res: Response,
  status: number,
  code: string,
  title: string,
  detail: string
): void {
  const correlationId =
    typeof res.locals.correlationId === "string" ? res.locals.correlationId : undefined;
  const body = buildProblemBody(req, status, code, title, detail, correlationId);
  res.status(status).type("application/problem+json").json(body);
}

export function notFoundHandler(req: Request, res: Response): void {
  sendProblem(
    req,
    res,
    404,
    "not-found",
    "Not Found",
    `Endpoint ${req.method} ${req.originalUrl || req.path} tidak ditemukan.`
  );
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const correlationId =
    typeof res.locals.correlationId === "string" ? res.locals.correlationId : undefined;

  if (err instanceof ProblemError) {
    sendProblem(req, res, err.status, err.code, err.title, err.detail);
    return;
  }

  // Body JSON rusak dari express.json()
  if (
    typeof err === "object" &&
    err !== null &&
    "type" in err &&
    (err as { type?: unknown }).type === "entity.parse.failed"
  ) {
    sendProblem(
      req,
      res,
      400,
      "validation-error",
      "Validation Error",
      "Body permintaan bukan JSON yang valid."
    );
    return;
  }

  logger.error("Unhandled error in notification-service", correlationId, {
    error: err instanceof Error ? err.message : String(err),
  });

  sendProblem(
    req,
    res,
    500,
    "internal-error",
    "Internal Server Error",
    "Terjadi kesalahan internal pada notification-service."
  );
}
