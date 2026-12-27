import { config } from './config.js';
import { getDb } from './db.js';
import { orderEvents } from './events.js';
import type { Order, OrderStatus } from '../shared/types.js';

const LIFECYCLE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

const activeTimers = new Map<string, NodeJS.Timeout>();

export function advanceOrderStatus(orderId: string): Order | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as
    | {
        id: string;
        user_id: string;
        restaurant_id: string;
        restaurant_name: string;
        status: OrderStatus;
        items_json: string;
        subtotal: number;
        delivery_fee: number;
        taxes: number;
        total: number;
        delivery_address: string;
        eta_minutes: number;
        confirmation_id: string;
        status_history_json: string;
        created_at: string;
        updated_at: string;
      }
    | undefined;

  if (!row) return null;
  if (row.status === 'CANCELLED' || row.status === 'DELIVERED') {
    stopOrderSimulation(orderId);
    return null;
  }

  const idx = LIFECYCLE.indexOf(row.status);
  if (idx === -1 || idx >= LIFECYCLE.length - 1) {
    stopOrderSimulation(orderId);
    return null;
  }

  const nextStatus = LIFECYCLE[idx + 1];
  const now = new Date().toISOString();
  const history = JSON.parse(row.status_history_json || '[]') as {
    status: OrderStatus;
    timestamp: string;
  }[];
  history.push({ status: nextStatus, timestamp: now });

  db.prepare('UPDATE orders SET status = ?, status_history_json = ?, updated_at = ? WHERE id = ?').run(
    nextStatus,
    JSON.stringify(history),
    now,
    orderId
  );

  const updated: Order = {
    id: row.id,
    user_id: row.user_id,
    restaurant_id: row.restaurant_id,
    restaurant_name: row.restaurant_name,
    status: nextStatus,
    items: JSON.parse(row.items_json || '[]'),
    subtotal: row.subtotal,
    delivery_fee: row.delivery_fee,
    taxes: row.taxes,
    total: row.total,
    delivery_address: row.delivery_address,
    eta_minutes: row.eta_minutes,
    confirmation_id: row.confirmation_id,
    status_history: history,
    created_at: row.created_at,
    updated_at: now,
  };

  orderEvents.emitOrderUpdate(updated);
  if (nextStatus === 'DELIVERED') {
    stopOrderSimulation(orderId);
  }
  return updated;
}

export function scheduleOrderSimulation(orderId: string): void {
  if (config.orderSimIntervalMs <= 0) return;
  if (activeTimers.has(orderId)) return;

  const timer = setInterval(() => {
    const updated = advanceOrderStatus(orderId);
    if (!updated || updated.status === 'DELIVERED' || updated.status === 'CANCELLED') {
      stopOrderSimulation(orderId);
    }
  }, config.orderSimIntervalMs);

  // Don't keep Node process alive solely for order simulation timers (important for tests/evals)
  if (typeof timer.unref === 'function') timer.unref();
  activeTimers.set(orderId, timer);
}

export function stopOrderSimulation(orderId: string): void {
  const timer = activeTimers.get(orderId);
  if (timer) {
    clearInterval(timer);
    activeTimers.delete(orderId);
  }
}

export function stopAllSimulations(): void {
  for (const timer of activeTimers.values()) {
    clearInterval(timer);
  }
  activeTimers.clear();
}
