import { SpanKind, SpanStatusCode, context, propagation, trace } from "@opentelemetry/api";
import { logger } from "../observability/logger";
import { CircuitBreaker } from "../resilience/circuitBreaker";
import type { CircuitState, MenuItem } from "../types";

const tracer = trace.getTracer("order-service");

export class MenuNotFoundError extends Error {
  constructor(menuId: number) {
    super(`Menu dengan id ${menuId} tidak ditemukan di menu-service.`);
    this.name = "MenuNotFoundError";
  }
}

export interface MenuClientOptions {
  baseUrl: string;
  timeoutMs: number;
  maxRetries: number;
  retryDelayMs: number;
  circuitBreaker: CircuitBreaker;
}

export type MenuLookupResult =
  | { ok: true; menu: MenuItem; breakerState: CircuitState }
  | { ok: false; reason: string; breakerState: CircuitState };

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isValidMenuPayload(data: unknown): data is MenuItem {
  if (typeof data !== "object" || data === null) return false;
  const item = data as Record<string, unknown>;
  return (
    typeof item.id === "number" &&
    typeof item.name === "string" &&
    typeof item.price === "number" &&
    typeof item.available === "boolean"
  );
}

export class MenuClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly circuitBreaker: CircuitBreaker;

  constructor(options: MenuClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.timeoutMs = options.timeoutMs;
    this.maxRetries = options.maxRetries;
    this.retryDelayMs = options.retryDelayMs;
    this.circuitBreaker = options.circuitBreaker;
  }

  private async fetchMenuOnce(
    menuId: number,
    correlationId: string,
    attempt: number
  ): Promise<MenuItem> {
    const targetUrl = `${this.baseUrl}/menus/${menuId}`;

    return tracer.startActiveSpan(
      "HTTP GET menu-service/menus/:id",
      {
        kind: SpanKind.CLIENT,
        attributes: {
          "http.request.method": "GET",
          "url.full": targetUrl,
          "peer.service": "menu-service",
          "app.menu_id": menuId,
          "app.attempt": attempt,
        },
      },
      async (span) => {
        const controller = new AbortController();
        const timeoutHandle = setTimeout(() => controller.abort(), this.timeoutMs);

        try {
          const headers: Record<string, string> = {
            Accept: "application/json",
            "X-Correlation-ID": correlationId,
          };
          // Node fetch tidak otomatis mengirim traceparent, jadi kita injeksikan manual
          propagation.inject(context.active(), headers);

          const response = await fetch(targetUrl, {
            method: "GET",
            headers,
            signal: controller.signal,
          });

          span.setAttribute("http.response.status_code", response.status);

          if (response.status === 404) {
            span.setStatus({ code: SpanStatusCode.OK });
            throw new MenuNotFoundError(menuId);
          }

          if (!response.ok) {
            throw new Error(`menu-service returned HTTP ${response.status}`);
          }

          const payload = (await response.json()) as unknown;
          if (!isValidMenuPayload(payload)) {
            throw new Error("menu-service returned invalid menu payload");
          }

          span.setStatus({ code: SpanStatusCode.OK });
          return payload;
        } catch (err) {
          if (!(err instanceof MenuNotFoundError)) {
            span.recordException(err instanceof Error ? err : new Error(String(err)));
            span.setStatus({
              code: SpanStatusCode.ERROR,
              message: err instanceof Error ? err.message : String(err),
            });
          }
          throw err;
        } finally {
          clearTimeout(timeoutHandle);
          span.end();
        }
      }
    );
  }

  public async getMenuWithResilience(
    menuId: number,
    correlationId: string
  ): Promise<MenuLookupResult> {
    if (!this.circuitBreaker.canRequest()) {
      const breakerState = this.circuitBreaker.getSnapshot().state;
      logger.warn("Circuit breaker OPEN, skipping menu-service call", correlationId, {
        menu_id: menuId,
        breaker_state: breakerState,
      });
      return { ok: false, reason: "circuit_breaker_open", breakerState };
    }

    let lastReason = "upstream_unavailable";
    const totalAttempts = 1 + this.maxRetries;

    for (let attempt = 1; attempt <= totalAttempts; attempt += 1) {
      try {
        const menu = await this.fetchMenuOnce(menuId, correlationId, attempt);
        this.circuitBreaker.recordSuccess();
        return {
          ok: true,
          menu,
          breakerState: this.circuitBreaker.getSnapshot().state,
        };
      } catch (err) {
        if (err instanceof MenuNotFoundError) {
          // 404 berarti menu-service hidup tapi item tidak ada, jadi jangan retry
          this.circuitBreaker.recordSuccess();
          throw err;
        }

        lastReason =
          err instanceof Error && err.name === "AbortError"
            ? `timeout_after_${this.timeoutMs}ms`
            : err instanceof Error
              ? err.message
              : "network_error";

        logger.warn("Attempt to call menu-service failed", correlationId, {
          menu_id: menuId,
          attempt,
          total_attempts: totalAttempts,
          reason: lastReason,
        });

        if (attempt < totalAttempts && this.retryDelayMs > 0) {
          await sleep(this.retryDelayMs);
        }
      }
    }

    this.circuitBreaker.recordFailure();
    const breakerState = this.circuitBreaker.getSnapshot().state;
    logger.warn("All retries exhausted; using fallback", correlationId, {
      menu_id: menuId,
      breaker_state: breakerState,
      reason: lastReason,
    });

    return { ok: false, reason: lastReason, breakerState };
  }
}
