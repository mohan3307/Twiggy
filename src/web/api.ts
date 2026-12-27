import type {
  CartSummary,
  Diet,
  Dish,
  Order,
  OrderPreview,
  Restaurant,
  ToolTraceEvent,
  UserProfile,
} from '../shared/types';

const TOKEN_KEY = 'twiggy_genie_token';

export const API_BASE = ((import.meta as unknown as { env?: { VITE_API_URL?: string } }).env?.VITE_API_URL ?? '').replace(/\/+$/, '');

export function apiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((init.headers as Record<string, string>) || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(apiUrl(path), { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export interface Preferences {
  favorite_restaurants: { restaurant_id: string; restaurant_name: string; order_count: number }[];
  usual_items: { dish_id: string; name: string; restaurant_id: string; restaurant_name: string; count: number }[];
}

export const api = {
  signup: (body: {
    email: string;
    password: string;
    name: string;
    city: string;
    address: string;
    diet: Diet;
    allergens: string[];
    budget: number;
  }) => request<{ user: UserProfile; token: string }>('/api/auth/signup', { method: 'POST', body: JSON.stringify(body) }),

  login: (email: string, password: string) =>
    request<{ user: UserProfile; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  getProfile: () => request<{ user: UserProfile; preferences: Preferences }>('/api/profile'),

  updateProfile: (patch: Partial<Pick<UserProfile, 'name' | 'city' | 'address' | 'diet' | 'allergens' | 'budget'>>) =>
    request<{ user: UserProfile }>('/api/profile', { method: 'PUT', body: JSON.stringify(patch) }),

  searchRestaurants: (params: Record<string, string | number | boolean | undefined>) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    return request<{ restaurants: Restaurant[]; total: number; city: string }>(`/api/restaurants?${qs.toString()}`);
  },

  getMenu: (restaurantId: string) =>
    request<{ restaurant: Restaurant; dishes: Dish[] }>(`/api/restaurants/${restaurantId}/menu`),

  getCart: () => request<CartSummary>('/api/cart'),

  addToCart: (dish_id: string, quantity = 1, replace_cart = false) =>
    request<CartSummary>('/api/cart/items', {
      method: 'POST',
      body: JSON.stringify({ dish_id, quantity, replace_cart }),
    }),

  updateCartItem: (dishId: string, quantity: number) =>
    request<CartSummary>(`/api/cart/items/${dishId}`, {
      method: 'PUT',
      body: JSON.stringify({ quantity }),
    }),

  clearCart: () => request<CartSummary>('/api/cart', { method: 'DELETE' }),

  previewOrder: () => request<OrderPreview>('/api/orders/preview', { method: 'POST' }),

  placeOrder: (confirmation_id: string, high_value_confirmed = false) =>
    request<Order>('/api/orders', {
      method: 'POST',
      body: JSON.stringify({ confirmation_id, high_value_confirmed }),
    }),

  listOrders: () => request<{ orders: Order[] }>('/api/orders'),

  cancelOrder: (orderId: string) =>
    request<Order>(`/api/orders/${orderId}/cancel`, { method: 'POST', body: JSON.stringify({ reason: 'User cancelled' }) }),

  advanceOrder: (orderId: string) =>
    request<Order>(`/api/orders/${orderId}/advance`, { method: 'POST' }),
};

export interface StreamHandlers {
  onToken: (text: string) => void;
  onToolCall: (trace: ToolTraceEvent) => void;
  onToolResult: (trace: ToolTraceEvent) => void;
  onCartUpdate: (cart: CartSummary) => void;
  onPreview: (preview: OrderPreview) => void;
  onOrder: (order: Order) => void;
  onDone: (data: {
    reply: string;
    tool_calls: ToolTraceEvent[];
    preview?: OrderPreview;
    order?: Order;
    latency_ms: number;
    model: string;
    estimated_cost_usd: number;
  }) => void;
  onError: (message: string) => void;
}

export async function streamChat(
  message: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  handlers: StreamHandlers
): Promise<void> {
  const token = getStoredToken();
  const res = await fetch(apiUrl('/api/chat/stream'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ message, history }),
  });

  if (!res.ok || !res.body) {
    const err = await res.json().catch(() => ({}));
    handlers.onError(err.message || `Chat request failed (${res.status})`);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let event = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      let payload: unknown;
      try {
        payload = JSON.parse(dataStr);
      } catch {
        continue;
      }

      switch (event) {
        case 'token':
          handlers.onToken((payload as { text: string }).text);
          break;
        case 'tool_call':
          handlers.onToolCall(payload as ToolTraceEvent);
          break;
        case 'tool_result':
          handlers.onToolResult(payload as ToolTraceEvent);
          break;
        case 'cart_update':
          handlers.onCartUpdate(payload as CartSummary);
          break;
        case 'preview':
          handlers.onPreview(payload as OrderPreview);
          break;
        case 'order':
          handlers.onOrder(payload as Order);
          break;
        case 'done':
          handlers.onDone(payload as Parameters<StreamHandlers['onDone']>[0]);
          break;
        case 'error':
          handlers.onError((payload as { message: string }).message);
          break;
      }
    }
  }
}
