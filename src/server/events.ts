import { EventEmitter } from 'node:events';
import type { Order } from '../shared/types.js';

class OrderEventBus extends EventEmitter {
  emitOrderUpdate(order: Order): void {
    this.emit(`user:${order.user_id}`, order);
    this.emit(`order:${order.id}`, order);
  }
}

export const orderEvents = new OrderEventBus();
orderEvents.setMaxListeners(200);
