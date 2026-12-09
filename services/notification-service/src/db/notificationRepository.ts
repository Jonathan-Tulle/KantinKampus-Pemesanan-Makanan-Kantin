import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Notification, OrderCreatedEvent } from "../types";

interface RawNotificationRow {
  id: number;
  order_id: number;
  user_id: string;
  menu_id: number;
  menu_name: string;
  quantity: number;
  total_price: number;
  order_status: string;
  degraded: number;
  message: string;
  correlation_id: string;
  event_created_at: string;
  received_at: string;
}

function mapRow(row: RawNotificationRow): Notification {
  return {
    id: row.id,
    order_id: row.order_id,
    user_id: row.user_id,
    menu_id: row.menu_id,
    menu_name: row.menu_name,
    quantity: row.quantity,
    total_price: row.total_price,
    order_status: row.order_status,
    degraded: row.degraded === 1,
    message: row.message,
    correlation_id: row.correlation_id,
    event_created_at: row.event_created_at,
    received_at: row.received_at,
  };
}

export class NotificationRepository {
  private readonly db: DatabaseSync;

  constructor(dbPath: string) {
    if (dbPath !== ":memory:") {
      fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    }
    this.db = new DatabaseSync(dbPath);
    this.initSchema();
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS notifications (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        order_id INTEGER NOT NULL,
        user_id TEXT NOT NULL,
        menu_id INTEGER NOT NULL,
        menu_name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        total_price INTEGER NOT NULL,
        order_status TEXT NOT NULL,
        degraded INTEGER NOT NULL DEFAULT 0,
        message TEXT NOT NULL,
        correlation_id TEXT NOT NULL,
        event_created_at TEXT NOT NULL,
        received_at TEXT NOT NULL
      );
    `);
  }

  public createFromOrderEvent(event: OrderCreatedEvent): Notification {
    const receivedAt = new Date().toISOString();
    const degradedFlag = event.degraded ? 1 : 0;
    const message = event.degraded
      ? `Pesanan #${event.order_id} (${event.quantity}x ${event.menu_name}) diterima dalam mode terdegradasi (${event.status}).`
      : `Pesanan #${event.order_id} (${event.quantity}x ${event.menu_name}, total Rp${event.total_price}) berhasil dibuat.`;

    const stmt = this.db.prepare(`
      INSERT INTO notifications (
        order_id, user_id, menu_id, menu_name, quantity, total_price,
        order_status, degraded, message, correlation_id, event_created_at, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const result = stmt.run(
      event.order_id,
      event.user_id,
      event.menu_id,
      event.menu_name,
      event.quantity,
      event.total_price,
      event.status,
      degradedFlag,
      message,
      event.correlation_id,
      event.created_at,
      receivedAt
    );

    const insertedId = Number(result.lastInsertRowid);
    const created = this.findById(insertedId);
    if (!created) {
      throw new Error(`Failed to load inserted notification #${insertedId}`);
    }
    return created;
  }

  public list(userId?: string): Notification[] {
    if (userId) {
      const stmt = this.db.prepare(
        "SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC"
      );
      const rows = stmt.all(userId) as unknown as RawNotificationRow[];
      return rows.map(mapRow);
    }

    const stmt = this.db.prepare("SELECT * FROM notifications ORDER BY id DESC");
    const rows = stmt.all() as unknown as RawNotificationRow[];
    return rows.map(mapRow);
  }

  public findById(id: number): Notification | undefined {
    const stmt = this.db.prepare("SELECT * FROM notifications WHERE id = ?");
    const row = stmt.get(id) as unknown as RawNotificationRow | undefined;
    return row ? mapRow(row) : undefined;
  }

  public ping(): boolean {
    const row = this.db.prepare("SELECT 1 AS ok").get() as { ok: number } | undefined;
    return row?.ok === 1;
  }

  public close(): void {
    this.db.close();
  }
}
