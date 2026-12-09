export type UserRole = "user" | "admin";

export interface AuthUser {
  sub: string;
  role: UserRole;
}

export const ORDER_STATUSES = [
  "PENDING_VERIFICATION",
  "CREATED",
  "PREPARING",
  "READY",
  "COMPLETED",
  "CANCELLED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export type MenuSource = "live" | "fallback";

export type CircuitState = "CLOSED" | "OPEN" | "HALF_OPEN";

export interface CircuitSnapshot {
  state: CircuitState;
  failureCount: number;
  failureThreshold: number;
  resetTimeoutMs: number;
  openedAt: number | null;
}

export interface MenuItem {
  id: number;
  name: string;
  price: number;
  available: boolean;
}

export interface Order {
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
  degraded: boolean;
  correlation_id: string;
  created_at: string;
  updated_at: string;
}

export interface OrderCreatedEvent {
  order_id: number;
  user_id: string;
  menu_id: number;
  menu_name: string;
  quantity: number;
  total_price: number;
  status: OrderStatus;
  degraded: boolean;
  correlation_id: string;
  created_at: string;
}
