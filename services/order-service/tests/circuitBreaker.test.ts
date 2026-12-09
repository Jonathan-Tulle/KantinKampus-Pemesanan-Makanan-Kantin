import { describe, expect, it } from "vitest";
import { CircuitBreaker } from "../src/resilience/circuitBreaker";

describe("CircuitBreaker", () => {
  it("transitions CLOSED -> OPEN -> HALF_OPEN -> CLOSED on recovery", () => {
    let fakeNow = 1_000;
    const transitions: string[] = [];

    const breaker = new CircuitBreaker({
      failureThreshold: 2,
      resetTimeoutMs: 5_000,
      now: () => fakeNow,
      onStateChange: (from, to) => transitions.push(`${from}->${to}`),
    });

    expect(breaker.getSnapshot().state).toBe("CLOSED");
    expect(breaker.canRequest()).toBe(true);

    // Gagal pertama masih CLOSED
    breaker.recordFailure();
    expect(breaker.getSnapshot().state).toBe("CLOSED");
    expect(breaker.canRequest()).toBe(true);

    // Gagal kedua membuka circuit
    breaker.recordFailure();
    expect(breaker.getSnapshot().state).toBe("OPEN");
    expect(breaker.canRequest()).toBe(false);

    // Belum melewati resetTimeoutMs, masih OPEN
    fakeNow += 4_999;
    expect(breaker.canRequest()).toBe(false);

    // Setelah resetTimeoutMs, masuk HALF_OPEN untuk 1 request percobaan
    fakeNow += 1;
    expect(breaker.canRequest()).toBe(true);
    expect(breaker.getSnapshot().state).toBe("HALF_OPEN");
    expect(breaker.canRequest()).toBe(false);

    // Berhasil -> pulih kembali ke CLOSED
    breaker.recordSuccess();
    expect(breaker.getSnapshot().state).toBe("CLOSED");
    expect(breaker.getSnapshot().failureCount).toBe(0);
    expect(transitions).toEqual(["CLOSED->OPEN", "OPEN->HALF_OPEN", "HALF_OPEN->CLOSED"]);
  });

  it("re-opens immediately if HALF_OPEN probe fails", () => {
    let fakeNow = 1_000;
    const breaker = new CircuitBreaker({
      failureThreshold: 1,
      resetTimeoutMs: 1_000,
      now: () => fakeNow,
    });

    breaker.recordFailure();
    expect(breaker.getSnapshot().state).toBe("OPEN");

    fakeNow += 1_000;
    expect(breaker.canRequest()).toBe(true);
    expect(breaker.getSnapshot().state).toBe("HALF_OPEN");

    breaker.recordFailure();
    expect(breaker.getSnapshot().state).toBe("OPEN");
    expect(breaker.canRequest()).toBe(false);
  });
});
