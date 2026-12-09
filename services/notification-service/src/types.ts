export interface OrderCreatedEvent {
  order_id: number;
  user_id: string;
  menu_id: number;
  menu_name: string;
  quantity: number;
  total_price: number;
  status: string;
  degraded?: boolean;
  correlation_id: string;
  created_at: string;
}

export interface Notification {
  id: number;
  order_id: number;
  user_id: string;
  menu_id: number;
  menu_name: string;
  quantity: number;
  total_price: number;
  order_status: string;
  degraded: boolean;
  message: string;
  correlation_id: string;
  event_created_at: string;
  received_at: string;
}
