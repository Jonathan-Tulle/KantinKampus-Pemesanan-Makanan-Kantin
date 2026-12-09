import amqp from "amqplib";
import { logger } from "../observability/logger";
import type { OrderCreatedEvent } from "../types";

export interface OrderEventPublisher {
  publishOrderCreated(event: OrderCreatedEvent): Promise<boolean>;
  close(): Promise<void>;
}

type AmqpConnection = Awaited<ReturnType<typeof amqp.connect>>;
type AmqpChannel = Awaited<ReturnType<AmqpConnection["createChannel"]>>;

export class RabbitMQOrderEventPublisher implements OrderEventPublisher {
  private connection: AmqpConnection | null = null;
  private channel: AmqpChannel | null = null;
  private readonly amqpUrl: string;
  private readonly queueName: string;

  constructor(amqpUrl: string, queueName: string) {
    this.amqpUrl = amqpUrl;
    this.queueName = queueName;
  }

  private async ensureChannel(): Promise<AmqpChannel> {
    if (this.channel) {
      return this.channel;
    }

    const conn = await amqp.connect(this.amqpUrl);
    conn.on("error", (err) => {
      logger.warn("RabbitMQ connection error", undefined, { error: err.message });
      this.connection = null;
      this.channel = null;
    });
    conn.on("close", () => {
      this.connection = null;
      this.channel = null;
    });

    const ch = await conn.createChannel();
    await ch.assertQueue(this.queueName, { durable: true });

    this.connection = conn;
    this.channel = ch;
    return ch;
  }

  public async publishOrderCreated(event: OrderCreatedEvent): Promise<boolean> {
    try {
      const channel = await this.ensureChannel();
      const payload = Buffer.from(JSON.stringify(event), "utf-8");

      const ok = channel.sendToQueue(this.queueName, payload, {
        persistent: true,
        contentType: "application/json",
        correlationId: event.correlation_id,
        headers: {
          "x-correlation-id": event.correlation_id,
          "x-event-name": "order.created",
        },
      });

      logger.info("Published order.created event", event.correlation_id, {
        order_id: event.order_id,
        queue: this.queueName,
      });

      return ok;
    } catch (err) {
      logger.warn("Failed to publish order.created event", event.correlation_id, {
        order_id: event.order_id,
        error: err instanceof Error ? err.message : String(err),
      });
      this.channel = null;
      this.connection = null;
      return false;
    }
  }

  public async close(): Promise<void> {
    try {
      if (this.channel) {
        await this.channel.close();
      }
      if (this.connection) {
        await this.connection.close();
      }
    } catch {
      // Abaikan error saat shutdown jika koneksi broker sudah tertutup
    } finally {
      this.channel = null;
      this.connection = null;
    }
  }
}

export class NoopOrderEventPublisher implements OrderEventPublisher {
  public async publishOrderCreated(_event: OrderCreatedEvent): Promise<boolean> {
    return true;
  }

  public async close(): Promise<void> {
    return;
  }
}
