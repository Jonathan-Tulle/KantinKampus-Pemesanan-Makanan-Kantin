import amqp from "amqplib";
import type { NotificationRepository } from "../db/notificationRepository";
import { logger } from "../observability/logger";
import type { Notification, OrderCreatedEvent } from "../types";

type AmqpConnection = Awaited<ReturnType<typeof amqp.connect>>;
type AmqpChannel = Awaited<ReturnType<AmqpConnection["createChannel"]>>;

function isValidOrderCreatedEvent(value: unknown): value is OrderCreatedEvent {
  if (typeof value !== "object" || value === null) return false;
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.order_id === "number" &&
    typeof obj.user_id === "string" &&
    typeof obj.menu_id === "number" &&
    typeof obj.menu_name === "string" &&
    typeof obj.quantity === "number" &&
    typeof obj.total_price === "number" &&
    typeof obj.status === "string" &&
    typeof obj.created_at === "string"
  );
}

export class OrderEventConsumer {
  private readonly amqpUrl: string;
  private readonly queueName: string;
  private readonly reconnectDelayMs: number;
  private readonly repository: NotificationRepository;

  private connection: AmqpConnection | null = null;
  private channel: AmqpChannel | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(
    amqpUrl: string,
    queueName: string,
    repository: NotificationRepository,
    reconnectDelayMs = 3000
  ) {
    this.amqpUrl = amqpUrl;
    this.queueName = queueName;
    this.repository = repository;
    this.reconnectDelayMs = reconnectDelayMs;
  }

  public isConnected(): boolean {
    return this.connection !== null && this.channel !== null;
  }

  public processRawEvent(
    rawContent: string | Buffer,
    fallbackCorrelationId?: string
  ): Notification {
    const parsed: unknown = JSON.parse(
      typeof rawContent === "string" ? rawContent : rawContent.toString("utf-8")
    );

    if (!isValidOrderCreatedEvent(parsed)) {
      throw new Error("Invalid order.created event payload");
    }

    const correlationId =
      typeof parsed.correlation_id === "string" && parsed.correlation_id.trim().length > 0
        ? parsed.correlation_id
        : fallbackCorrelationId || "none";

    const normalizedEvent: OrderCreatedEvent = {
      ...parsed,
      correlation_id: correlationId,
    };

    const notification = this.repository.createFromOrderEvent(normalizedEvent);

    logger.info("Consumed order.created event and stored notification", correlationId, {
      notification_id: notification.id,
      order_id: notification.order_id,
      user_id: notification.user_id,
      queue: this.queueName,
    });

    return notification;
  }

  public async start(): Promise<void> {
    this.stopped = false;
    await this.connectAndConsume();
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.reconnectTimer) {
      return;
    }

    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connectAndConsume();
    }, this.reconnectDelayMs);
  }

  private async connectAndConsume(): Promise<void> {
    if (this.stopped) return;

    try {
      const conn = await amqp.connect(this.amqpUrl);
      conn.on("error", (err) => {
        logger.warn("RabbitMQ consumer connection error", undefined, {
          error: err.message,
        });
        this.connection = null;
        this.channel = null;
        this.scheduleReconnect();
      });
      conn.on("close", () => {
        this.connection = null;
        this.channel = null;
        this.scheduleReconnect();
      });

      const ch = await conn.createChannel();
      await ch.assertQueue(this.queueName, { durable: true });
      await ch.prefetch(10);

      await ch.consume(this.queueName, (msg) => {
        if (!msg) return;

        const headerCorr =
          typeof msg.properties.headers?.["x-correlation-id"] === "string"
            ? msg.properties.headers["x-correlation-id"]
            : msg.properties.correlationId;

        try {
          this.processRawEvent(msg.content, headerCorr);
          ch.ack(msg);
        } catch (err) {
          logger.error("Failed to process order.created event", headerCorr, {
            error: err instanceof Error ? err.message : String(err),
          });
          // Jangan requeue payload rusak agar tidak infinite loop
          ch.nack(msg, false, false);
        }
      });

      this.connection = conn;
      this.channel = ch;

      logger.info("RabbitMQ consumer listening for order.created events", undefined, {
        queue: this.queueName,
      });
    } catch (err) {
      logger.warn("Failed to connect RabbitMQ consumer, retrying", undefined, {
        error: err instanceof Error ? err.message : String(err),
        retry_ms: this.reconnectDelayMs,
      });
      this.connection = null;
      this.channel = null;
      this.scheduleReconnect();
    }
  }

  public async stop(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    try {
      if (this.channel) {
        await this.channel.close();
      }
      if (this.connection) {
        await this.connection.close();
      }
    } catch {
      // Abaikan error saat shutdown
    } finally {
      this.channel = null;
      this.connection = null;
    }
  }
}
