import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { hashPassword } from "../security/password";
import type { MenuItem, SeedAccountInput, UserRecord, UserRole } from "../types";

interface RawMenuRow {
  id: number;
  name: string;
  price: number;
  available: number;
  created_at: string;
  updated_at: string;
}

interface RawUserRow {
  id: number;
  username: string;
  password_hash: string;
  role: string;
  created_at: string;
}

export interface CreateMenuInput {
  name: string;
  price: number;
  available: boolean;
}

export interface MenuRepositoryOptions {
  dbPath: string;
  seedSampleMenus?: boolean;
  seedAccounts?: SeedAccountInput[];
}

const DEFAULT_SAMPLE_MENUS: CreateMenuInput[] = [
  { name: "Nasi Goreng Kampus", price: 15000, available: true },
  { name: "Mie Ayam Bakso", price: 14000, available: true },
  { name: "Ayam Geprek Sambal Matah", price: 18000, available: true },
  { name: "Es Teh Manis", price: 5000, available: true },
  { name: "Soto Ayam Spesial", price: 16000, available: false },
];

function mapMenuRow(row: RawMenuRow): MenuItem {
  return {
    id: row.id,
    name: row.name,
    price: row.price,
    available: Boolean(row.available),
  };
}

function mapUserRow(row: RawUserRow): UserRecord {
  return {
    id: row.id,
    username: row.username,
    password_hash: row.password_hash,
    role: row.role === "admin" ? "admin" : ("user" as UserRole),
    created_at: row.created_at,
  };
}

export class MenuRepository {
  private readonly db: DatabaseSync;

  constructor(options: MenuRepositoryOptions) {
    if (options.dbPath !== ":memory:") {
      const dir = path.dirname(options.dbPath);
      fs.mkdirSync(dir, { recursive: true });
    }

    this.db = new DatabaseSync(options.dbPath);
    this.initSchema();

    if (options.seedSampleMenus) {
      this.seedMenusIfEmpty();
    }

    if (options.seedAccounts && options.seedAccounts.length > 0) {
      for (const account of options.seedAccounts) {
        if (account.username.trim() && account.password) {
          this.upsertSeedAccount(account);
        }
      }
    }
  }

  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS menus (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        price INTEGER NOT NULL,
        available INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `);
  }

  private seedMenusIfEmpty(): void {
    const countRow = this.db.prepare("SELECT COUNT(*) AS count FROM menus").get() as {
      count: number;
    };
    if (countRow.count > 0) return;

    for (const item of DEFAULT_SAMPLE_MENUS) {
      this.createMenu(item);
    }
  }

  public upsertSeedAccount(account: SeedAccountInput): void {
    const existing = this.findUserByUsername(account.username);
    if (existing) return;

    const now = new Date().toISOString();
    const passwordHash = hashPassword(account.password);
    this.db
      .prepare(
        "INSERT INTO users (username, password_hash, role, created_at) VALUES (?, ?, ?, ?)"
      )
      .run(account.username, passwordHash, account.role, now);
  }

  public findAllMenus(): MenuItem[] {
    const rows = this.db
      .prepare("SELECT * FROM menus ORDER BY id ASC")
      .all() as unknown as RawMenuRow[];
    return rows.map(mapMenuRow);
  }

  public findMenuById(id: number): MenuItem | null {
    const row = this.db
      .prepare("SELECT * FROM menus WHERE id = ?")
      .get(id) as unknown as RawMenuRow | undefined;
    return row ? mapMenuRow(row) : null;
  }

  public createMenu(input: CreateMenuInput): MenuItem {
    const now = new Date().toISOString();
    const result = this.db
      .prepare(
        "INSERT INTO menus (name, price, available, created_at, updated_at) VALUES (?, ?, ?, ?, ?)"
      )
      .run(input.name, input.price, input.available ? 1 : 0, now, now);

    const insertedId = Number(result.lastInsertRowid);
    const created = this.findMenuById(insertedId);
    if (!created) {
      throw new Error("Gagal membaca menu yang baru disimpan.");
    }
    return created;
  }

  public findUserByUsername(username: string): UserRecord | null {
    const row = this.db
      .prepare("SELECT * FROM users WHERE username = ?")
      .get(username) as unknown as RawUserRow | undefined;
    return row ? mapUserRow(row) : null;
  }

  public ping(): boolean {
    const row = this.db.prepare("SELECT 1 AS ok").get() as { ok: number } | undefined;
    return row?.ok === 1;
  }

  public close(): void {
    this.db.close();
  }
}
