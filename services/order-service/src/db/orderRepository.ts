import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { MenuSource, Order, OrderStatus } from "../types";

export interface CreateOrderInput {
  user_id: string;
  menu_id: number;
  menu_name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  notes: string | null;
  status: OrderStatus;
  menu_source: MenuSource;
  degraded: boolean;
  correlation_id: string;
}

interface RawOrderRow {
  id: number;
  user_id: string;
  menu_id: number;
  menu_name: string;
  quantity: number;
  unit_price: number;
  total_price: number;
  notes: string | null;
  status: OrderStatus;
  menu_source: MenuSource;
  degraded: number;
  correlation_id: string;
  created_at: string;
  updated_at: string;
}

function mapRow(row: RawOrderRow): Order {
  return {
    id: row.id,
    user_id: row.user_id,
    menu_id: row.menu_id,
    menu_name: row.menu_name,
    quantity: row.quantity,
    unit_price: row.unit_price,
    total_price: row.total_price,
    notes: row.notes,
    status: row.status,
    menu_source: row.menu_source,
    degraded: Boolean(row.degraded),
    correlation_id: row.correlation_id,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export class OrderRepository {
  private readonly db: DatabaseSync;

  constructor(dbPath: string, seedSampleData = false) {
    if (dbPath !== ":memory:") {
      const dir = path.dirname(dbPath);
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new DatabaseSync(dbPath);
    this.initSchema();

    if (seedSampleData) {
      this.seedIfEmpty();
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS orders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        menu_id INTEGER NOT NULL,
        menu_name TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        unit_price INTEGER NOT NULL,
        total_price INTEGER NOT NULL,
        notes TEXT,
        status TEXT NOT NULL,
        menu_source TEXT NOT NULL,
        degraded INTEGER NOT NULL DEFAULT 0,
        correlation_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);
  }

  private seedIfEmpty(): void {
    const countRow = this.db.prepare("SELECT COUNT(*) AS count FROM orders").get() as {
      count: number;
    };
    if (countRow.count > 0) return;

    this.create({
      user_id: "user1",
      menu_id: 1,
      menu_name: "Nasi Goreng Kampus",
      quantity: 1,
      unit_price: 15000,
      total_price: 15000,
      notes: "Contoh pesanan awal",
      status: "CREATED",
      menu_source: "live",
      degraded: false,
      correlation_id: "seed-initial-order",
    });
  }

  public create(input: CreateOrderInput): Order {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        `INSERT INTO orders (
          user_id, menu_id, menu_name, quantity, unit_price, total_price,
          notes, status, menu_source, degraded, correlation_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        input.user_id,
        input.menu_id,
        input.menu_name,
        input.quantity,
        input.unit_price,
        input.total_price,
        input.notes,
        input.status,
        input.menu_source,
        input.degraded ? 1 : 0,
        input.correlation_id,
        now,
        now
      );

    const insertedId = Number(result.lastInsertRowid);
    const created = this.findById(insertedId);
    if (!created) {
      throw new Error("Gagal membaca pesanan yang baru disimpan.");
    }
    return created;
  }

  public findAll(userId?: string): Order[] {
    if (userId) {
      const rows = this.db
        .prepare("SELECT * FROM orders WHERE user_id = ? ORDER BY id DESC")
        .all(userId) as unknown as RawOrderRow[];
      return rows.map(mapRow);
    }

    const rows = this.db
      .prepare("SELECT * FROM orders ORDER BY id DESC")
      .all() as unknown as RawOrderRow[];
    return rows.map(mapRow);
  }

  public findById(id: number): Order | null {
    const row = this.db
      .prepare("SELECT * FROM orders WHERE id = ?")
      .get(id) as unknown as RawOrderRow | undefined;
    return row ? mapRow(row) : null;
  }

  public updateStatus(id: number, status: OrderStatus): Order | null {
    const existing = this.findById(id);
    if (!existing) return null;

    const now = new Date().toISOString();
    this.db
      .prepare("UPDATE orders SET status = ?, updated_at = ? WHERE id = ?")
      .run(status, now, id);

    return this.findById(id);
  }

  public ping(): boolean {
    const row = this.db.prepare("SELECT 1 AS ok").get() as { ok: number } | undefined;
    return row?.ok === 1;
  }

  public close(): void {
    this.db.close();
  }
}
