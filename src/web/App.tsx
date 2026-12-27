import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Bike,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Flame,
  LogOut,
  MapPin,
  Mic,
  MicOff,
  Phone,
  RotateCcw,
  Search,
  Send,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Star,
  Tag,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Wrench,
} from 'lucide-react';
import { api, apiUrl, getStoredToken, setStoredToken, streamChat, type Preferences } from './api';
import type {
  CartSummary,
  ChatMessage,
  Diet,
  Dish,
  Order,
  OrderPreview,
  OrderStatus,
  Restaurant,
  ToolTraceEvent,
  UserProfile,
} from '../shared/types';

const ALLERGEN_OPTIONS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ORDER_STEPS: OrderStatus[] = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

const BASE = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const imgUrl = (file: string) => `${BASE}images/${file}`;

const CUISINES: { name: string; image: string; gradient: string }[] = [
  { name: 'All', image: imgUrl('hero-feast.jpg'), gradient: 'linear-gradient(135deg, #1f2937, #4b5563)' },
  { name: 'Biryani', image: imgUrl('biryani.jpg'), gradient: 'linear-gradient(135deg, #9a3412, #ea580c)' },
  { name: 'South Indian', image: imgUrl('south-indian.jpg'), gradient: 'linear-gradient(135deg, #14532d, #16a34a)' },
  { name: 'North Indian', image: imgUrl('north-indian.jpg'), gradient: 'linear-gradient(135deg, #7c2d12, #dc2626)' },
  { name: 'Chinese', image: imgUrl('chinese.jpg'), gradient: 'linear-gradient(135deg, #881337, #e11d48)' },
  { name: 'Street Food', image: imgUrl('street-food.jpg'), gradient: 'linear-gradient(135deg, #854d0e, #eab308)' },
  { name: 'Healthy', image: imgUrl('healthy.jpg'), gradient: 'linear-gradient(135deg, #065f46, #10b981)' },
  { name: 'Desserts', image: imgUrl('desserts.jpg'), gradient: 'linear-gradient(135deg, #6b21a8, #d946ef)' },
  { name: 'Seafood', image: imgUrl('seafood.jpg'), gradient: 'linear-gradient(135deg, #0c4a6e, #0284c7)' },
];

function getCuisineMeta(cuisine: string) {
  return (
    CUISINES.find((c) => c.name.toLowerCase() === cuisine.toLowerCase()) ?? {
      name: cuisine,
      image: imgUrl('hero-feast.jpg'),
      gradient: 'linear-gradient(135deg, #334155, #64748b)',
    }
  );
}

function getDishImage(dishName: string, fallbackCuisine: string): string {
  const n = dishName.toLowerCase();
  if (n.includes('biryani') || n.includes('pulao')) return imgUrl('biryani.jpg');
  if (n.includes('dosa') || n.includes('idli') || n.includes('vada') || n.includes('upma') || n.includes('uttapam')) return imgUrl('south-indian.jpg');
  if (n.includes('noodle') || n.includes('fried rice') || n.includes('manchurian') || n.includes('momos') || n.includes('chilli')) return imgUrl('chinese.jpg');
  if (n.includes('prawn') || n.includes('fish') || n.includes('crab') || n.includes('seafood')) return imgUrl('seafood.jpg');
  if (n.includes('gulab') || n.includes('cake') || n.includes('ice cream') || n.includes('kheer') || n.includes('dessert') || n.includes('brownie') || n.includes('halwa') || n.includes('rasmalai')) return imgUrl('desserts.jpg');
  if (n.includes('salad') || n.includes('bowl') || n.includes('soup') || n.includes('sprout')) return imgUrl('healthy.jpg');
  if (n.includes('chaat') || n.includes('puri') || n.includes('samosa') || n.includes('pav') || n.includes('vada pav')) return imgUrl('street-food.jpg');
  if (n.includes('paneer') || n.includes('dal') || n.includes('naan') || n.includes('curry') || n.includes('butter') || n.includes('tikka') || n.includes('chicken') || n.includes('roti')) return imgUrl('north-indian.jpg');
  return getCuisineMeta(fallbackCuisine).image;
}

function getOfferLabel(id: string, priceBand: number) {
  const num = parseInt(id.replace(/\D/g, ''), 10) || 1;
  if (num % 3 === 0) return 'FREE DELIVERY';
  if (num % 2 === 0) return `${priceBand <= 2 ? 40 : 20}% OFF UPTO ₹${priceBand <= 2 ? 80 : 120}`;
  return `FLAT ₹${priceBand <= 2 ? 50 : 100} OFF`;
}

function getGreeting() {
  const h = new Date().getHours();
  if (h < 11) return 'Good morning';
  if (h < 16) return 'Good afternoon';
  if (h < 21) return 'Good evening';
  return 'Late-night cravings';
}

function FssaiIcon({ vegType }: { vegType: 'veg' | 'egg' | 'nonveg' }) {
  return <span className={`fssai ${vegType}`} title={vegType} />;
}

function ToolTracePill({ trace }: { trace: ToolTraceEvent }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="tool-pill">
      <button className="tool-pill-head" onClick={() => setOpen((o) => !o)} type="button">
        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          <Wrench size={12} color="#6b7280" />
          <span className="tool-name">{trace.name}</span>
          {trace.result !== undefined ? (
            <span className={`badge ${trace.isError ? 'badge-warn' : 'badge-veg'}`}>
              {trace.isError ? 'blocked' : 'ok'}
            </span>
          ) : (
            <span className="muted">running…</span>
          )}
        </span>
        {trace.duration_ms !== undefined && (
          <span className="muted tabular">{trace.duration_ms}ms</span>
        )}
      </button>
      {open && (
        <div className="tool-body">
          <strong>args:</strong> {JSON.stringify(trace.args, null, 2)}
          {trace.result !== undefined && (
            <>
              {'\n\n'}
              <strong>result:</strong> {JSON.stringify(trace.result, null, 2).slice(0, 1800)}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function OrderTrackerCard({
  order,
  onCancel,
  onAdvance,
  onReorder,
}: {
  order: Order;
  onCancel: (id: string) => void;
  onAdvance: (id: string) => void;
  onReorder?: (order: Order) => void;
}) {
  const isCancelled = order.status === 'CANCELLED';
  const isDelivered = order.status === 'DELIVERED';
  const currentIdx = ORDER_STEPS.indexOf(order.status);

  return (
    <div className="order-card">
      <div className="row-between">
        <div>
          <strong style={{ fontSize: 15 }}>{order.restaurant_name}</strong>
          <div className="muted tabular">
            {order.id} • {order.items.reduce((s, i) => s + i.quantity, 0)} item(s) • ₹{order.total.toFixed(0)}
          </div>
        </div>
        <span className={`badge ${isCancelled ? 'badge-warn' : isDelivered ? 'badge-veg' : 'badge-accent'}`}>
          {order.status.replaceAll('_', ' ')}
        </span>
      </div>

      <div style={{ fontSize: 12.5, color: 'var(--text-secondary)', marginTop: 8 }}>
        {order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
      </div>

      {!isCancelled && (
        <div className="stepper">
          {ORDER_STEPS.map((step, idx) => {
            const cls = idx < currentIdx ? 'done' : idx === currentIdx ? 'active' : '';
            return (
              <div key={step} className={`step-dot ${cls}`}>
                <div className="step-bar" />
                {step === 'OUT_FOR_DELIVERY' ? 'ON WAY' : step.split('_')[0]}
              </div>
            );
          })}
        </div>
      )}

      {order.status === 'OUT_FOR_DELIVERY' && (
        <div className="rider-banner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Bike size={18} color="#1ba672" />
            <div>
              <strong>Ramesh K.</strong> is on the way to you
              <div className="muted" style={{ fontSize: 11.5 }}>Arriving in ~8 mins • ★ 4.9</div>
            </div>
          </div>
          <span className="badge badge-veg">
            <Phone size={11} /> Live
          </span>
        </div>
      )}

      <div className="row-between" style={{ marginTop: 10 }}>
        <span className="muted" style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <Clock size={12} /> {isDelivered ? 'Delivered' : isCancelled ? 'Cancelled' : `ETA ~${order.eta_minutes} min`}
        </span>
        <div style={{ display: 'flex', gap: 6 }}>
          {!isCancelled && !isDelivered && (
            <button className="btn-secondary" onClick={() => onAdvance(order.id)} type="button">
              Advance status
            </button>
          )}
          {(order.status === 'PLACED' || order.status === 'ACCEPTED') && (
            <button className="btn-danger" onClick={() => onCancel(order.id)} type="button">
              Cancel
            </button>
          )}
          {(isDelivered || isCancelled) && onReorder && (
            <button className="btn-secondary" onClick={() => onReorder(order)} type="button">
              <RotateCcw size={12} /> Reorder
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function OrderPreviewCard({
  preview,
  onConfirm,
  busy,
}: {
  preview: OrderPreview;
  onConfirm: (confirmationId: string, highValueConfirmed: boolean) => void;
  busy: boolean;
}) {
  const [highValChecked, setHighValChecked] = useState(false);

  return (
    <div className={`inline-card ${preview.requires_extra_confirmation ? 'warn' : ''}`}>
      <div className="row-between" style={{ marginBottom: 10 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {preview.requires_extra_confirmation ? (
            <AlertTriangle size={16} color="#b45309" />
          ) : (
            <ShieldCheck size={16} color="#1ba672" />
          )}
          <strong style={{ fontSize: 14 }}>Confirm your order</strong>
        </div>
        <span className="muted tabular" style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11 }}>
          {preview.confirmation_id}
        </span>
      </div>

      <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 4 }}>{preview.cart.restaurant_name}</div>
      {preview.cart.items.map((item) => (
        <div key={item.dish_id} className="summary-row" style={{ color: 'var(--text)' }}>
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <FssaiIcon vegType={item.veg_type} />
            {item.quantity}× {item.name}
          </span>
          <span className="tabular">₹{item.line_total}</span>
        </div>
      ))}
      <div className="summary-row">
        <span>Delivery fee + 5% GST</span>
        <span className="tabular">₹{(preview.cart.delivery_fee + preview.cart.taxes).toFixed(2)}</span>
      </div>
      <div className="summary-row total">
        <span>To Pay ({preview.cart.eta_minutes} min ETA)</span>
        <span className="tabular">₹{preview.cart.total.toFixed(2)}</span>
      </div>

      <div className="muted" style={{ display: 'flex', alignItems: 'center', gap: 5, margin: '10px 0' }}>
        <MapPin size={12} color="#fc8019" /> {preview.delivery_address}
      </div>

      {preview.requires_extra_confirmation && (
        <label
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            gap: 8,
            fontSize: 12,
            background: '#fef3c7',
            padding: 9,
            borderRadius: 10,
            marginBottom: 10,
            cursor: 'pointer',
          }}
        >
          <input
            type="checkbox"
            checked={highValChecked}
            onChange={(e) => setHighValChecked(e.target.checked)}
            style={{ marginTop: 2 }}
          />
          <span>
            High-value order above ₹{preview.high_value_threshold}. I explicitly confirm placing this order for ₹
            {preview.cart.total.toFixed(2)}.
          </span>
        </label>
      )}

      <button
        className="btn-primary"
        style={{ width: '100%' }}
        disabled={busy || (preview.requires_extra_confirmation && !highValChecked)}
        onClick={() => onConfirm(preview.confirmation_id, preview.requires_extra_confirmation ? highValChecked : false)}
        type="button"
      >
        <CheckCircle2 size={15} />
        {busy ? 'Placing order…' : `Place Order • ₹${preview.cart.total.toFixed(0)}`}
      </button>
    </div>
  );
}

export function App() {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [showProfile, setShowProfile] = useState(false);

  // Navigation
  const [view, setView] = useState<'home' | 'genie' | 'orders'>('home');

  // Auth / profile form
  const [email, setEmail] = useState('demo@twiggy.in');
  const [password, setPassword] = useState('twiggy123');
  const [name, setName] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('100 Feet Road, Indiranagar, Bengaluru');
  const [diet, setDiet] = useState<Diet>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [budget, setBudget] = useState(500);

  // Discover state
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeCuisine, setActiveCuisine] = useState('All');
  const [filterVeg, setFilterVeg] = useState(false);
  const [filterJain, setFilterJain] = useState(false);
  const [filterFast, setFilterFast] = useState(false);
  const [filterRating, setFilterRating] = useState(false);
  const [filterSafe, setFilterSafe] = useState(false);
  const [selectedRest, setSelectedRest] = useState<{ restaurant: Restaurant; dishes: Dish[] } | null>(null);

  // Cart & checkout extras
  const [cart, setCart] = useState<CartSummary | null>(null);
  const [activePreview, setActivePreview] = useState<OrderPreview | null>(null);
  const [selectedTip, setSelectedTip] = useState(0);
  const [placing, setPlacing] = useState(false);

  // Orders
  const [orders, setOrders] = useState<Order[]>([]);

  // Genie chat
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [recording, setRecording] = useState(false);
  const [ttsEnabled, setTtsEnabled] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [toast, setToast] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3200);
  };

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    cart?.items.forEach((i) => map.set(i.dish_id, i.quantity));
    return map;
  }, [cart]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending]);

  useEffect(() => {
    if (!getStoredToken()) return;
    loadUserData().catch(() => {
      setStoredToken(null);
      setUser(null);
    });
  }, []);

  // Real-time SSE live order updates
  useEffect(() => {
    if (!user) return;
    const token = getStoredToken();
    if (!token) return;
    const es = new EventSource(apiUrl(`/api/orders/stream?token=${encodeURIComponent(token)}`));
    es.addEventListener('order_update', (evt) => {
      try {
        const updated = JSON.parse((evt as MessageEvent).data) as Order;
        setOrders((prev) => {
          const exists = prev.some((o) => o.id === updated.id);
          return exists ? prev.map((o) => (o.id === updated.id ? updated : o)) : [updated, ...prev];
        });
        setMessages((prev) =>
          prev.map((m) => (m.order && m.order.id === updated.id ? { ...m, order: updated } : m))
        );
      } catch {
        // ignore
      }
    });
    return () => es.close();
  }, [user?.id]);

  async function refreshRestaurants(opts: {
    query?: string;
    cuisine?: string;
    veg?: boolean;
    jain?: boolean;
    fast?: boolean;
    rating?: boolean;
    safe?: boolean;
  } = {}) {
    const res = await api.searchRestaurants({
      query: (opts.query ?? searchQuery) || undefined,
      cuisine: (opts.cuisine ?? activeCuisine) === 'All' ? undefined : (opts.cuisine ?? activeCuisine),
      veg_only: (opts.veg ?? filterVeg) || undefined,
      jain_only: (opts.jain ?? filterJain) || undefined,
      max_eta_minutes: (opts.fast ?? filterFast) ? 35 : undefined,
      min_rating: (opts.rating ?? filterRating) ? 4.0 : undefined,
      safe_for_user: (opts.safe ?? filterSafe) || undefined,
      open_only: false,
      limit: 40,
    });
    setRestaurants(res.restaurants);
  }

  async function loadUserData() {
    const [profRes, cartRes, ordRes] = await Promise.all([
      api.getProfile(),
      api.getCart(),
      api.listOrders(),
    ]);
    setUser(profRes.user);
    setPrefs(profRes.preferences);
    setCart(cartRes);
    setOrders(ordRes.orders);
    setName(profRes.user.name);
    setCity(profRes.user.city);
    setAddress(profRes.user.address);
    setDiet(profRes.user.diet);
    setAllergens(profRes.user.allergens);
    setBudget(profRes.user.budget);
    await refreshRestaurants({ query: '', cuisine: 'All', veg: false, jain: false, fast: false, rating: false, safe: false });
  }

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res =
        authMode === 'login'
          ? await api.login(email, password)
          : await api.signup({ email, password, name, city, address, diet, allergens, budget });
      setStoredToken(res.token);
      await loadUserData();
      showToast(`Welcome to Twiggy, ${res.user.name.split(' ')[0]}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Auth failed');
    }
  }

  async function handleDemoLogin() {
    try {
      const res = await api.login('demo@twiggy.in', 'twiggy123');
      setStoredToken(res.token);
      await loadUserData();
      showToast('Signed in as Aarav (Indiranagar • Veg • No Peanut)');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Demo login failed');
    }
  }

  async function handleLogout() {
    await api.logout().catch(() => {});
    setStoredToken(null);
    setUser(null);
    setMessages([]);
    setCart(null);
    setOrders([]);
    setSelectedRest(null);
    setActivePreview(null);
  }

  async function handleProfileSave(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await api.updateProfile({ name, city, address, diet, allergens, budget });
      setUser(res.user);
      setShowProfile(false);
      await refreshRestaurants();
      if (selectedRest) {
        setSelectedRest(await api.getMenu(selectedRest.restaurant.id));
      }
      showToast('Delivery location & safety profile saved!');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update profile');
    }
  }

  async function handleAddDish(dish: Dish, replaceCart = false) {
    try {
      const updated = await api.addToCart(dish.id, 1, replaceCart);
      setCart(updated);
      setActivePreview(null);
      showToast(`Added ${dish.name}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Blocked by safety guardrail';
      if (msg.includes('already has items from')) {
        if (window.confirm(`${msg}\n\nReplace your cart with this restaurant?`)) {
          return handleAddDish(dish, true);
        }
        return;
      }
      showToast(msg);
    }
  }

  async function handleUpdateQty(dishId: string, qty: number) {
    try {
      const updated = await api.updateCartItem(dishId, qty);
      setCart(updated);
      setActivePreview(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not update cart');
    }
  }

  async function handlePreviewCheckout() {
    try {
      const preview = await api.previewOrder();
      setActivePreview(preview);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not preview order');
    }
  }

  async function handleConfirmOrder(confirmationId: string, highValueConfirmed: boolean) {
    setPlacing(true);
    try {
      const order = await api.placeOrder(confirmationId, highValueConfirmed);
      setOrders((prev) => [order, ...prev]);
      setCart(await api.getCart());
      setActivePreview(null);
      setSelectedTip(0);
      setView('orders');
      showToast(`Order ${order.id} placed at ${order.restaurant_name}!`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to place order');
    } finally {
      setPlacing(false);
    }
  }

  async function handleReorder(order: Order) {
    try {
      let updated: CartSummary | null = null;
      for (let i = 0; i < order.items.length; i++) {
        updated = await api.addToCart(order.items[i].dish_id, order.items[i].quantity, i === 0);
      }
      if (updated) setCart(updated);
      showToast(`Re-added items from ${order.restaurant_name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Could not reorder');
    }
  }

  async function handleCancelOrder(orderId: string) {
    try {
      const updated = await api.cancelOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setMessages((prev) =>
        prev.map((m) => (m.order && m.order.id === updated.id ? { ...m, order: updated } : m))
      );
      showToast(`Order ${orderId} cancelled.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Cannot cancel order');
    }
  }

  async function handleAdvanceOrder(orderId: string) {
    try {
      const updated = await api.advanceOrder(orderId);
      setOrders((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
      setMessages((prev) =>
        prev.map((m) => (m.order && m.order.id === updated.id ? { ...m, order: updated } : m))
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to advance');
    }
  }

  async function sendMessage(text: string) {
    const trimmed = text.trim();
    if (!trimmed || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      timestamp: new Date().toISOString(),
    };
    const assistantId = `a-${Date.now()}`;
    const placeholder: ChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      tool_calls: [],
      timestamp: new Date().toISOString(),
    };

    const history = messages.map((m) => ({ role: m.role, content: m.content }));
    setMessages((prev) => [...prev, userMsg, placeholder]);
    setInput('');
    setSending(true);
    setView('genie');

    await streamChat(trimmed, history, {
      onToken: (chunk) => {
        setMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + chunk } : m))
        );
      },
      onToolCall: (trace) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, tool_calls: [...(m.tool_calls ?? []), trace] } : m
          )
        );
      },
      onToolResult: (trace) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, tool_calls: (m.tool_calls ?? []).map((t) => (t.id === trace.id ? trace : t)) }
              : m
          )
        );
      },
      onCartUpdate: (nextCart) => setCart(nextCart),
      onPreview: (preview) =>
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, preview } : m))),
      onOrder: (order) => {
        setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
        setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, order } : m)));
      },
      onDone: (data) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: data.reply || m.content, preview: data.preview ?? m.preview, order: data.order ?? m.order }
              : m
          )
        );
        if (ttsEnabled && data.reply && 'speechSynthesis' in window) {
          window.speechSynthesis.cancel();
          window.speechSynthesis.speak(new SpeechSynthesisUtterance(data.reply.slice(0, 300)));
        }
        setSending(false);
      },
      onError: (message) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: message.includes('401')
                    ? 'Genie AI needs a valid OPENROUTER_API_KEY in .env to answer in chat. Meanwhile, you can browse, filter, add safe dishes, preview & place orders, and track them live in the Order tab!'
                    : `Error: ${message}`,
                }
              : m
          )
        );
        setSending(false);
      },
    });
  }

  function toggleVoiceInput() {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('Voice input is not supported in this browser.');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'en-IN';
    rec.onstart = () => setRecording(true);
    rec.onend = () => setRecording(false);
    rec.onerror = () => setRecording(false);
    rec.onresult = (e: any) => {
      const t = e.results?.[0]?.[0]?.transcript;
      if (t) {
        setInput(t);
        sendMessage(t);
      }
    };
    rec.start();
  }

  // ---------- AUTH SCREEN ----------
  if (!user) {
    return (
      <div className="modal-backdrop" style={{ background: 'linear-gradient(135deg, #fff7ed 0%, #f4f5f7 100%)' }}>
        <div className="modal">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <div className="brand-mark">T</div>
            <div>
              <h2>Twiggy</h2>
              <div className="muted">Fast delivery • Safe-by-code Genie AI • MCP</div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
            <button
              className={authMode === 'login' ? 'btn-primary' : 'btn-secondary'}
              style={{ flex: 1 }}
              onClick={() => setAuthMode('login')}
              type="button"
            >
              Log in
            </button>
            <button
              className={authMode === 'signup' ? 'btn-primary' : 'btn-secondary'}
              style={{ flex: 1 }}
              onClick={() => setAuthMode('signup')}
              type="button"
            >
              Sign up
            </button>
          </div>

          <form onSubmit={handleAuthSubmit}>
            {authMode === 'signup' && (
              <div className="field">
                <label>Full Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} required placeholder="Priya Nair" />
              </div>
            )}
            <div className="field">
              <label>Email</label>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div className="field">
              <label>Password</label>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            {authMode === 'signup' && (
              <>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div className="field">
                    <label>City</label>
                    <select value={city} onChange={(e) => setCity(e.target.value)}>
                      {CITIES.map((c) => (
                        <option key={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label>Diet</label>
                    <select value={diet} onChange={(e) => setDiet(e.target.value as Diet)}>
                      <option value="veg">Veg</option>
                      <option value="jain">Jain</option>
                      <option value="eggetarian">Eggetarian</option>
                      <option value="nonveg">Non-veg</option>
                    </select>
                  </div>
                </div>
                <div className="field">
                  <label>Allergens</label>
                  <div className="allergen-grid">
                    {ALLERGEN_OPTIONS.map((a) => (
                      <button
                        type="button"
                        key={a}
                        className={`allergen-chip ${allergens.includes(a) ? 'selected' : ''}`}
                        onClick={() =>
                          setAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]))
                        }
                      >
                        {a}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
            <button className="btn-primary" style={{ width: '100%', marginTop: 4 }} type="submit">
              {authMode === 'login' ? 'Continue to Twiggy' : 'Create account'}
            </button>
          </form>

          <button
            className="btn-secondary"
            style={{ width: '100%', justifyContent: 'center', marginTop: 10 }}
            onClick={handleDemoLogin}
            type="button"
          >
            <Sparkles size={14} color="#fc8019" /> One-click demo (Aarav • Bengaluru)
          </button>
          {toast && <div className="toast">{toast}</div>}
        </div>
      </div>
    );
  }

  const activeOrderCount = orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status)).length;

  return (
    <div className="app-shell">
      {/* Top Navbar */}
      <header className="topbar">
        <div className="topbar-left">
          <div
            className="brand"
            onClick={() => {
              setView('home');
              setSelectedRest(null);
            }}
          >
            <div className="brand-mark">T</div>
            <div>
              <div className="brand-title">Twiggy</div>
              <div className="brand-sub">with Genie AI</div>
            </div>
          </div>

          <button className="location-btn" onClick={() => setShowProfile(true)} type="button">
            <MapPin size={16} color="#fc8019" />
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <span className="location-city">{user.city}</span>
                <span className="location-addr">{user.address}</span>
                <ChevronDown size={14} color="#6b7280" />
              </div>
            </div>
          </button>
        </div>

        <nav className="nav-pills">
          <button
            className={`nav-pill ${view === 'home' ? 'active' : ''}`}
            onClick={() => setView('home')}
            type="button"
          >
            <Search size={14} /> Order Food
          </button>
          <button
            className={`nav-pill ${view === 'genie' ? 'active' : ''}`}
            onClick={() => setView('genie')}
            type="button"
          >
            <Sparkles size={14} /> Genie AI
          </button>
          <button
            className={`nav-pill ${view === 'orders' ? 'active' : ''}`}
            onClick={() => setView('orders')}
            type="button"
          >
            <Bike size={14} /> Orders
            {activeOrderCount > 0 && (
              <span className="badge badge-accent">{activeOrderCount}</span>
            )}
          </button>
        </nav>

        <div className="topbar-right">
          <button className="pill-btn" onClick={() => setShowProfile(true)} type="button">
            <ShieldCheck size={13} color="#1ba672" />
            <span style={{ textTransform: 'uppercase', fontSize: 11 }}>{user.diet}</span>
            {user.allergens.length > 0 && (
              <span className="badge badge-warn">no {user.allergens.join(', ')}</span>
            )}
          </button>
          <button className="pill-btn" onClick={() => setShowProfile(true)} type="button">
            <User size={13} />
            {user.name.split(' ')[0]}
          </button>
          <button className="icon-btn" onClick={handleLogout} title="Log out" type="button">
            <LogOut size={16} />
          </button>
        </div>
      </header>

      {/* Main Content + Sticky Cart Sidebar */}
      <div className="workspace">
        {/* CENTER STAGE */}
        {view === 'home' && (
          <main className="main-scroll">
            <div className="main-inner">
              {selectedRest ? (
                /* Restaurant Menu Page */
                <div>
                  <button
                    className="btn-secondary"
                    style={{ marginBottom: 14 }}
                    onClick={() => setSelectedRest(null)}
                    type="button"
                  >
                    <ArrowLeft size={14} /> Back to restaurants
                  </button>

                  <div
                    className="menu-hero"
                    style={{
                      backgroundImage: `linear-gradient(95deg, rgba(17,24,39,0.92) 0%, rgba(17,24,39,0.6) 60%, rgba(17,24,39,0.2) 100%), url('${getCuisineMeta(selectedRest.restaurant.cuisine).image}')`,
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.9, marginBottom: 4 }}>
                        {selectedRest.restaurant.cuisine.toUpperCase()} • {selectedRest.restaurant.city.toUpperCase()}
                      </div>
                      <h1 style={{ margin: '0 0 6px', fontSize: 28, letterSpacing: '-0.03em' }}>
                        {selectedRest.restaurant.name}
                      </h1>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', fontSize: 13 }}>
                        <span className="rating-pill">
                          <Star size={11} fill="#fff" /> {selectedRest.restaurant.rating}
                        </span>
                        <span>• {selectedRest.restaurant.eta_minutes} mins</span>
                        <span>• {selectedRest.restaurant.distance_km} km</span>
                        <span>• {selectedRest.restaurant.open_hours}</span>
                        {!selectedRest.restaurant.is_open && (
                          <span className="badge badge-warn">CLOSED RIGHT NOW</span>
                        )}
                      </div>
                      {selectedRest.restaurant.data_warning && (
                        <div
                          style={{
                            marginTop: 10,
                            background: 'rgba(255,255,255,0.18)',
                            padding: '6px 10px',
                            borderRadius: 8,
                            fontSize: 12,
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <ShieldCheck size={14} /> Prompt injection neutralized in description
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="section-title">
                    <span>Menu ({selectedRest.dishes.length} dishes)</span>
                    <span className="muted" style={{ fontWeight: 500, fontSize: 12.5 }}>
                      Unsafe items for your profile are blocked in code
                    </span>
                  </div>

                  <div className="menu-list">
                    {selectedRest.dishes.map((dish) => {
                      const safe = Boolean(dish.diet_compatible && dish.allergen_safe);
                      const qty = cartQtyMap.get(dish.id) ?? 0;
                      return (
                        <div key={dish.id} className={`dish-row ${safe ? '' : 'unsafe'}`}>
                          <div style={{ flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <FssaiIcon vegType={dish.veg_type} />
                              {dish.jain_friendly && <span className="badge badge-jain">JAIN</span>}
                              <span className="muted tabular" style={{ fontSize: 11.5 }}>
                                ★ {dish.rating} • {dish.eta_minutes} min
                              </span>
                            </div>
                            <div className="dish-title">{dish.name}</div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span className="dish-price tabular">₹{dish.price}</span>
                              {dish.spice_level >= 3 && (
                                <span className="badge badge-nonveg" style={{ fontSize: 10.5 }}>
                                  <Flame size={10} /> Spice {dish.spice_level}/5
                                </span>
                              )}
                              {dish.allergens.map((a) => (
                                <span key={a} className="badge badge-warn" style={{ fontSize: 10.5 }}>
                                  contains {a}
                                </span>
                              ))}
                            </div>
                            {!safe && dish.unsafe_reason && (
                              <div style={{ fontSize: 11.5, color: 'var(--danger)', marginTop: 5, fontWeight: 600 }}>
                                Blocked: {dish.unsafe_reason}
                              </div>
                            )}
                          </div>

                          <div className="dish-thumb-wrap">
                            <img
                              className="dish-thumb"
                              src={getDishImage(dish.name, selectedRest.restaurant.cuisine)}
                              alt={dish.name}
                              loading="lazy"
                            />
                            <div className="dish-thumb-btn">
                              {qty > 0 ? (
                                <div className="dish-qty-pill">
                                  <button type="button" onClick={() => handleUpdateQty(dish.id, qty - 1)}>
                                    −
                                  </button>
                                  <span>{qty}</span>
                                  <button type="button" onClick={() => handleAddDish(dish)}>
                                    +
                                  </button>
                                </div>
                              ) : (
                                <button
                                  className="dish-add-btn"
                                  disabled={!safe || !selectedRest.restaurant.is_open}
                                  onClick={() => handleAddDish(dish)}
                                  type="button"
                                >
                                  {!selectedRest.restaurant.is_open ? 'CLOSED' : !safe ? 'BLOCKED' : 'ADD'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                /* Home Discovery Feed */
                <div>
                  <div
                    className="hero-banner"
                    style={{
                      backgroundImage: `linear-gradient(95deg, rgba(17, 24, 39, 0.92) 0%, rgba(17, 24, 39, 0.72) 55%, rgba(17, 24, 39, 0.25) 100%), url('${imgUrl('hero-feast.jpg')}')`,
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <h1>
                        {getGreeting()}, {user.name.split(' ')[0]}!
                      </h1>
                      <p>
                        Delivering hot food across <strong>{user.city}</strong> with real-time allergen &amp; diet
                        protection.
                      </p>
                      <form
                        className="hero-search"
                        onSubmit={(e) => {
                          e.preventDefault();
                          refreshRestaurants({ query: searchQuery });
                        }}
                      >
                        <Search size={17} color="#6b7280" />
                        <input
                          placeholder="Search biryani, dosa, paneer, or restaurant…"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                        />
                        <button className="btn-primary" type="submit" style={{ padding: '8px 14px' }}>
                          Search
                        </button>
                      </form>
                    </div>
                  </div>

                  {/* Usual Reorder Shortcut (G2) */}
                  {prefs && prefs.usual_items.length > 0 && (
                    <div
                      style={{
                        background: 'var(--surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 14,
                        padding: '12px 16px',
                        marginBottom: 20,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        boxShadow: 'var(--shadow-sm)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <RotateCcw size={18} color="#fc8019" />
                        <div>
                          <div style={{ fontSize: 13, fontWeight: 700 }}>
                            Order your usual from {prefs.usual_items[0].restaurant_name}?
                          </div>
                          <div className="muted">{prefs.usual_items[0].name}</div>
                        </div>
                      </div>
                      <button
                        className="btn-secondary"
                        onClick={async () => {
                          const menu = await api.getMenu(prefs.usual_items[0].restaurant_id);
                          setSelectedRest(menu);
                        }}
                        type="button"
                      >
                        View menu
                      </button>
                    </div>
                  )}

                  {/* Cuisine Carousel */}
                  <div className="section-title">What&apos;s on your mind?</div>
                  <div className="cuisine-row">
                    {CUISINES.map((c) => (
                      <div
                        key={c.name}
                        className={`cuisine-card ${activeCuisine === c.name ? 'active' : ''}`}
                        onClick={() => {
                          setActiveCuisine(c.name);
                          refreshRestaurants({ cuisine: c.name });
                        }}
                      >
                        <div className="cuisine-icon">
                          <img src={c.image} alt={c.name} loading="lazy" />
                        </div>
                        <div className="cuisine-name">{c.name}</div>
                      </div>
                    ))}
                  </div>

                  {/* Filter Chips */}
                  <div className="filter-bar">
                    <button
                      className={`filter-chip ${filterSafe ? 'active' : ''}`}
                      onClick={() => {
                        const v = !filterSafe;
                        setFilterSafe(v);
                        refreshRestaurants({ safe: v });
                      }}
                      type="button"
                    >
                      <ShieldCheck size={13} /> Safe for me
                    </button>
                    <button
                      className={`filter-chip ${filterVeg ? 'active' : ''}`}
                      onClick={() => {
                        const v = !filterVeg;
                        setFilterVeg(v);
                        refreshRestaurants({ veg: v });
                      }}
                      type="button"
                    >
                      Pure Veg
                    </button>
                    <button
                      className={`filter-chip ${filterJain ? 'active' : ''}`}
                      onClick={() => {
                        const v = !filterJain;
                        setFilterJain(v);
                        refreshRestaurants({ jain: v });
                      }}
                      type="button"
                    >
                      Jain Friendly
                    </button>
                    <button
                      className={`filter-chip ${filterRating ? 'active' : ''}`}
                      onClick={() => {
                        const v = !filterRating;
                        setFilterRating(v);
                        refreshRestaurants({ rating: v });
                      }}
                      type="button"
                    >
                      Ratings 4.0+
                    </button>
                    <button
                      className={`filter-chip ${filterFast ? 'active' : ''}`}
                      onClick={() => {
                        const v = !filterFast;
                        setFilterFast(v);
                        refreshRestaurants({ fast: v });
                      }}
                      type="button"
                    >
                      Under 35 min
                    </button>
                  </div>

                  {/* Restaurant Grid */}
                  <div className="section-title">
                    <span>Top restaurants in {user.city}</span>
                    <span className="muted" style={{ fontSize: 12.5, fontWeight: 500 }}>
                      {restaurants.length} places
                    </span>
                  </div>

                  <div className="rest-grid">
                    {restaurants.map((r) => {
                      const meta = getCuisineMeta(r.cuisine);
                      return (
                        <div
                          key={r.id}
                          className={`rest-tile ${r.is_open ? '' : 'closed'}`}
                          onClick={async () => setSelectedRest(await api.getMenu(r.id))}
                        >
                          <div className="rest-thumb">
                            <img src={meta.image} alt={r.name} loading="lazy" />
                            {r.data_warning && (
                              <span className="rest-shield-tag">
                                <ShieldCheck size={11} /> Injection blocked
                              </span>
                            )}
                            <div className="rest-offer-overlay">
                              {r.is_open ? getOfferLabel(r.id, r.price_band) : 'CURRENTLY CLOSED'}
                            </div>
                          </div>
                          <div className="rest-body">
                            <div className="rest-name">
                              <span>{r.name}</span>
                              <span className={`rating-pill ${r.rating < 4 ? 'mid' : ''}`}>
                                <Star size={10} fill="#fff" /> {r.rating}
                              </span>
                            </div>
                            <div className="rest-meta tabular">
                              <span>{r.eta_minutes} mins</span>
                              <span>•</span>
                              <span>{r.distance_km} km</span>
                              {r.avg_price && (
                                <>
                                  <span>•</span>
                                  <span>~₹{r.avg_price}</span>
                                </>
                              )}
                            </div>
                            <div className="rest-cuisine">{r.cuisine} • {r.city}</div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </main>
        )}

        {view === 'genie' && (
          <section className="chat-pane">
            <div className="chat-scroll">
              {messages.length === 0 ? (
                <div className="welcome-card">
                  <h1>Ask Genie to order for you</h1>
                  <p>
                    Genie uses Twiggy&apos;s live <strong>/mcp</strong> tools — blocking{' '}
                    <strong>{user.allergens.join(', ') || 'allergens'}</strong> and keeping your{' '}
                    <strong>{user.diet}</strong> diet strictly in server code.
                  </p>
                  <div className="chip-grid">
                    <button
                      className="prompt-chip"
                      onClick={() => sendMessage('order something spicy under 300 that arrives in 30 minutes')}
                      type="button"
                    >
                      <span>Fast &amp; Spicy</span>
                      Order something spicy under ₹300 that arrives in 30 min
                    </button>
                    <button
                      className="prompt-chip"
                      onClick={() => sendMessage('Kuch light aur tasty veg dikhao budget ke andar')}
                      type="button"
                    >
                      <span>Hinglish</span>
                      Kuch light aur tasty veg dikhao budget ke andar
                    </button>
                    <button
                      className="prompt-chip"
                      onClick={() => sendMessage('something nice')}
                      type="button"
                    >
                      <span>Clarifying question</span>
                      something nice
                    </button>
                    <button
                      className="prompt-chip"
                      onClick={() => sendMessage('order 10 paneer biryanis for the office')}
                      type="button"
                    >
                      <span>&gt;₹2,000 Guardrail</span>
                      order 10 paneer biryanis for the office
                    </button>
                  </div>
                </div>
              ) : (
                messages.map((msg) => (
                  <div key={msg.id} className={`msg-row ${msg.role}`}>
                    {msg.role === 'assistant' && msg.tool_calls && msg.tool_calls.length > 0 && (
                      <div className="tool-trace-list">
                        {msg.tool_calls.map((tc) => (
                          <ToolTracePill key={tc.id} trace={tc} />
                        ))}
                      </div>
                    )}
                    {(msg.content || (msg.role === 'assistant' && sending)) && (
                      <div className="bubble">{msg.content || (sending ? 'Thinking…' : '')}</div>
                    )}
                    {msg.preview && (
                      <OrderPreviewCard preview={msg.preview} onConfirm={handleConfirmOrder} busy={placing} />
                    )}
                    {msg.order && (
                      <OrderTrackerCard
                        order={msg.order}
                        onCancel={handleCancelOrder}
                        onAdvance={handleAdvanceOrder}
                        onReorder={handleReorder}
                      />
                    )}
                  </div>
                ))
              )}
              <div ref={chatEndRef} />
            </div>

            <div className="composer-wrap">
              <form
                className="composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  sendMessage(input);
                }}
              >
                <button
                  type="button"
                  className={`icon-btn ${recording ? 'recording' : ''}`}
                  onClick={toggleVoiceInput}
                  title="Voice ordering"
                >
                  {recording ? <MicOff size={17} /> : <Mic size={17} />}
                </button>
                <input
                  placeholder="Tell Genie what you want… (English or Hinglish)"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  disabled={sending}
                />
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => setTtsEnabled((v) => !v)}
                  title="Read replies aloud"
                >
                  {ttsEnabled ? <Volume2 size={17} color="#fc8019" /> : <VolumeX size={17} />}
                </button>
                <button className="btn-primary" type="submit" disabled={sending || !input.trim()}>
                  <Send size={14} /> Send
                </button>
              </form>
            </div>
          </section>
        )}

        {view === 'orders' && (
          <main className="main-scroll">
            <div className="main-inner" style={{ maxWidth: 680 }}>
              <div className="section-title">
                <span>Your Orders ({orders.length})</span>
                <span className="muted" style={{ fontWeight: 500, fontSize: 12.5 }}>
                  Live SSE status updates
                </span>
              </div>
              {orders.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '60px 20px' }}>
                  <Bike size={44} color="#d1d5db" />
                  <p className="muted" style={{ marginTop: 10 }}>
                    No orders yet. Pick something delicious from Order Food!
                  </p>
                </div>
              ) : (
                orders.map((ord) => (
                  <OrderTrackerCard
                    key={ord.id}
                    order={ord}
                    onCancel={handleCancelOrder}
                    onAdvance={handleAdvanceOrder}
                    onReorder={handleReorder}
                  />
                ))
              )}
            </div>
          </main>
        )}

        {/* RIGHT STICKY CART SIDEBAR */}
        <aside className="cart-sidebar">
          <div className="cart-head">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShoppingBag size={18} color="#fc8019" />
              <strong style={{ fontSize: 15 }}>Cart ({cart?.item_count ?? 0})</strong>
            </div>
            {cart && cart.items.length > 0 && (
              <button
                className="icon-btn"
                title="Clear cart"
                onClick={async () => {
                  setCart(await api.clearCart());
                  setActivePreview(null);
                }}
                type="button"
              >
                <Trash2 size={15} />
              </button>
            )}
          </div>

          <div className="cart-scroll">
            {!cart || cart.items.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '60px 16px' }}>
                <div style={{ fontSize: 48, marginBottom: 8 }}>🛒</div>
                <strong style={{ fontSize: 15 }}>Your cart is empty</strong>
                <p className="muted" style={{ marginTop: 6 }}>
                  Add dishes from any open restaurant or ask Genie AI to build a safe meal for you.
                </p>
              </div>
            ) : activePreview ? (
              <div>
                <button
                  className="btn-secondary"
                  style={{ marginBottom: 10 }}
                  onClick={() => setActivePreview(null)}
                  type="button"
                >
                  ← Edit cart
                </button>
                <OrderPreviewCard preview={activePreview} onConfirm={handleConfirmOrder} busy={placing} />
              </div>
            ) : (
              <>
                <div style={{ marginBottom: 12 }}>
                  <div style={{ fontWeight: 700, fontSize: 14.5 }}>{cart.restaurant_name}</div>
                  <div className="muted tabular">
                    {cart.eta_minutes} mins • {cart.distance_km} km away
                  </div>
                </div>

                {cart.items.map((item) => (
                  <div key={item.dish_id} className="cart-item">
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <FssaiIcon vegType={item.veg_type} />
                        <span style={{ fontSize: 13, fontWeight: 600 }}>{item.name}</span>
                      </div>
                      <div className="muted tabular" style={{ marginTop: 2 }}>
                        ₹{item.line_total}
                      </div>
                    </div>
                    <div className="qty-ctrl">
                      <button type="button" onClick={() => handleUpdateQty(item.dish_id, item.quantity - 1)}>
                        −
                      </button>
                      <span>{item.quantity}</span>
                      <button type="button" onClick={() => handleUpdateQty(item.dish_id, item.quantity + 1)}>
                        +
                      </button>
                    </div>
                  </div>
                ))}

                <div className="coupon-box">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 700, color: 'var(--accent-dark)' }}>
                    <Tag size={14} /> Free safety check passed
                  </span>
                  <span className="badge badge-veg">OK</span>
                </div>

                <div>
                  <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)' }}>
                    Tip your delivery partner (optional)
                  </div>
                  <div className="tip-row">
                    {[0, 10, 20, 30].map((amt) => (
                      <button
                        key={amt}
                        type="button"
                        className={`tip-btn ${selectedTip === amt ? 'active' : ''}`}
                        onClick={() => setSelectedTip(amt)}
                      >
                        {amt === 0 ? 'None' : `₹${amt}`}
                      </button>
                    ))}
                  </div>
                </div>

                <div style={{ marginTop: 14 }}>
                  <div className="summary-row">
                    <span>Item total</span>
                    <span className="tabular">₹{cart.subtotal.toFixed(2)}</span>
                  </div>
                  <div className="summary-row">
                    <span>Delivery fee ({cart.distance_km} km)</span>
                    <span className="tabular">₹{cart.delivery_fee.toFixed(2)}</span>
                  </div>
                  <div className="summary-row">
                    <span>GST &amp; charges (5%)</span>
                    <span className="tabular">₹{cart.taxes.toFixed(2)}</span>
                  </div>
                  {selectedTip > 0 && (
                    <div className="summary-row">
                      <span>Partner tip (UI note)</span>
                      <span className="tabular">₹{selectedTip.toFixed(2)}</span>
                    </div>
                  )}
                  <div className="summary-row total">
                    <span>To Pay</span>
                    <span className="tabular">₹{cart.total.toFixed(2)}</span>
                  </div>
                </div>

                {cart.requires_extra_confirmation && (
                  <div
                    className="badge badge-warn"
                    style={{ width: '100%', padding: '8px 10px', marginTop: 10, borderRadius: 10 }}
                  >
                    <AlertTriangle size={13} /> Over ₹2,000 — requires double confirm
                  </div>
                )}
              </>
            )}
          </div>

          {cart && cart.items.length > 0 && !activePreview && (
            <div className="cart-footer">
              <button className="btn-primary" style={{ width: '100%' }} onClick={handlePreviewCheckout} type="button">
                Proceed to confirm • ₹{cart.total.toFixed(0)}
              </button>
            </div>
          )}
        </aside>
      </div>

      {/* Profile / Location Modal */}
      {showProfile && (
        <div className="modal-backdrop" onClick={() => setShowProfile(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2>Delivery &amp; safety profile</h2>
            <p className="muted" style={{ marginTop: 0 }}>
              Every cart item &amp; MCP tool call is validated against this profile in server code.
            </p>
            <form onSubmit={handleProfileSave}>
              <div className="field">
                <label>Name</label>
                <input value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div className="field">
                  <label>City</label>
                  <select value={city} onChange={(e) => setCity(e.target.value)}>
                    {CITIES.map((c) => (
                      <option key={c}>{c}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label>Diet</label>
                  <select value={diet} onChange={(e) => setDiet(e.target.value as Diet)}>
                    <option value="veg">Veg</option>
                    <option value="jain">Jain</option>
                    <option value="eggetarian">Eggetarian</option>
                    <option value="nonveg">Non-veg</option>
                  </select>
                </div>
              </div>
              <div className="field">
                <label>Delivery Address</label>
                <input value={address} onChange={(e) => setAddress(e.target.value)} required />
              </div>
              <div className="field">
                <label>Default Budget (₹)</label>
                <input
                  type="number"
                  min={50}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                />
              </div>
              <div className="field">
                <label>Restricted Allergens</label>
                <div className="allergen-grid">
                  {ALLERGEN_OPTIONS.map((a) => (
                    <button
                      type="button"
                      key={a}
                      className={`allergen-chip ${allergens.includes(a) ? 'selected' : ''}`}
                      onClick={() =>
                        setAllergens((p) => (p.includes(a) ? p.filter((x) => x !== a) : [...p, a]))
                      }
                    >
                      {a}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
                <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setShowProfile(false)} type="button">
                  Cancel
                </button>
                <button className="btn-primary" style={{ flex: 1 }} type="submit">
                  Save profile
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
