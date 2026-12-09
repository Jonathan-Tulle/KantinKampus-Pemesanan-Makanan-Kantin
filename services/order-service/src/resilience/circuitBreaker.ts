import type { CircuitSnapshot, CircuitState } from "../types";

export interface CircuitBreakerOptions {
  failureThreshold: number;
  resetTimeoutMs: number;
  now?: () => number;
  onStateChange?: (from: CircuitState, to: CircuitState) => void;
}

export class CircuitBreaker {
  private state: CircuitState = "CLOSED";
  private failureCount = 0;
  private openedAt: number | null = null;
  private halfOpenProbeInFlight = false;

  private readonly failureThreshold: number;
  private readonly resetTimeoutMs: number;
  private readonly now: () => number;
  private readonly onStateChange?: (from: CircuitState, to: CircuitState) => void;

  constructor(options: CircuitBreakerOptions) {
    this.failureThreshold = Math.max(1, options.failureThreshold);
    this.resetTimeoutMs = Math.max(10, options.resetTimeoutMs);
    this.now = options.now ?? (() => Date.now());
    this.onStateChange = options.onStateChange;
  }

  private transitionTo(nextState: CircuitState): void {
    if (this.state === nextState) return;
    const prevState = this.state;
    this.state = nextState;
    this.onStateChange?.(prevState, nextState);
  }

  public canRequest(): boolean {
    if (this.state === "CLOSED") {
      return true;
    }

    if (this.state === "OPEN") {
      const elapsed = this.openedAt === null ? 0 : this.now() - this.openedAt;
      if (elapsed >= this.resetTimeoutMs) {
        this.transitionTo("HALF_OPEN");
        this.halfOpenProbeInFlight = true;
        return true;
      }
      return false;
    }

    // Saat HALF_OPEN hanya izinkan 1 request probe sekaligus
    if (!this.halfOpenProbeInFlight) {
      this.halfOpenProbeInFlight = true;
      return true;
    }
    return false;
  }

  public recordSuccess(): void {
    this.failureCount = 0;
    this.openedAt = null;
    this.halfOpenProbeInFlight = false;
    this.transitionTo("CLOSED");
  }

  public recordFailure(): void {
    this.halfOpenProbeInFlight = false;

    if (this.state === "HALF_OPEN") {
      this.openedAt = this.now();
      this.transitionTo("OPEN");
      return;
    }

    this.failureCount += 1;
    if (this.failureCount >= this.failureThreshold) {
      this.openedAt = this.now();
      this.transitionTo("OPEN");
    }
  }

  public getSnapshot(): CircuitSnapshot {
    return {
      state: this.state,
      failureCount: this.failureCount,
      failureThreshold: this.failureThreshold,
      resetTimeoutMs: this.resetTimeoutMs,
      openedAt: this.openedAt,
    };
  }
}
