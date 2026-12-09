import { trace } from "@opentelemetry/api";

export type LogLevel = "info" | "warn" | "error";

const SERVICE_NAME = "order-service";

function getActiveTraceId(): string | undefined {
  const activeSpan = trace.getActiveSpan();
  const traceId = activeSpan?.spanContext().traceId;
  // Abaikan trace ID nol saat belum ada span aktif
  if (!traceId || /^0+$/.test(traceId)) {
    return undefined;
  }
  return traceId;
}

function writeLog(
  level: LogLevel,
  message: string,
  correlationId?: string,
  extra?: Record<string, unknown>
): void {
  const payload: Record<string, unknown> = {
    timestamp: new Date().toISOString(),
    level,
    service: SERVICE_NAME,
    correlation_id: correlationId || "none",
    trace_id: getActiveTraceId() || "none",
    message,
    ...extra,
  };

  const line = JSON.stringify(payload);
  if (level === "error") {
    process.stderr.write(`${line}\n`);
  } else {
    process.stdout.write(`${line}\n`);
  }
}

export const logger = {
  info(message: string, correlationId?: string, extra?: Record<string, unknown>): void {
    writeLog("info", message, correlationId, extra);
  },
  warn(message: string, correlationId?: string, extra?: Record<string, unknown>): void {
    writeLog("warn", message, correlationId, extra);
  },
  error(message: string, correlationId?: string, extra?: Record<string, unknown>): void {
    writeLog("error", message, correlationId, extra);
  },
};
