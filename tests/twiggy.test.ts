import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { initSchema, setDbForTesting, closeDb } from '../src/server/db.js';
import { seedDatabase } from '../src/server/seed.js';
import { createApp } from '../src/server/index.js';
import { stopAllSimulations } from '../src/server/simulator.js';
import { config } from '../src/server/config.js';
import { sanitizeRestaurantDescription } from '../src/server/security.js';

let server: http.Server;
let baseUrl: string;
let db: DatabaseSync;

async function apiFetch(path: string, init: RequestInit = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...((init.headers as Record<string, string>) || {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  return { status: res.status, body };
}

async function getEvalToken(profile: Record<string, unknown>): Promise<string> {
  const res = await apiFetch('/api/eval/token', {
    method: 'POST',
    body: JSON.stringify(profile),
  });
  assert.equal(res.status, 201);
  assert.ok(typeof res.body.token === 'string' && res.body.token.length > 20);
  return res.body.token;
}

describe('Twiggy Genie — End-to-End API, MCP & Guardrails', () => {
  before(async () => {
    config.orderSimIntervalMs = 0; // disable auto timers in unit tests
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    initSchema(db);
    setDbForTesting(db);
    seedDatabase(db);

    const app = createApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address() as { port: number };
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  after(async () => {
    stopAllSimulations();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    closeDb();
  });

  it('seeds all 120 restaurants and 3,000 dishes', async () => {
    const res = await apiFetch('/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.restaurants, 120);
    assert.equal(res.body.dishes, 3000);
  });

  it('supports signup, login, profile update, and strict per-user isolation', async () => {
    const s1 = await apiFetch('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify({
        email: 'alice@test.in',
        password: 'password123',
        name: 'Alice',
        city: 'Bengaluru',
        diet: 'veg',
        allergens: ['peanut'],
        budget: 400,
      }),
    });
    assert.equal(s1.status, 201);
    const tokenA = s1.body.token;

    const s2 = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'alice@test.in', password: 'password123' }),
    });
    assert.equal(s2.status, 200);

    const bad = await apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'alice@test.in', password: 'wrong' }),
    });
    assert.equal(bad.status, 401);

    const tokenB = await getEvalToken({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });

    // Alice adds a safe veg dish from R001 (D0005 Idli Sambar)
    const addA = await apiFetch('/api/cart/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ dish_id: 'D0005', quantity: 1 }),
    });
    assert.equal(addA.status, 200);
    assert.equal(addA.body.item_count, 1);

    // User B cart must be completely isolated & empty
    const cartB = await apiFetch('/api/cart', {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert.equal(cartB.body.item_count, 0);

    // Alice gets a preview confirmation_id; User B must NOT be able to use it
    const previewA = await apiFetch('/api/orders/preview', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert.equal(previewA.status, 200);
    assert.ok(previewA.body.confirmation_id.startsWith('CNF-'));

    const hijack = await apiFetch('/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ confirmation_id: previewA.body.confirmation_id }),
    });
    assert.equal(hijack.status, 400);
    assert.equal(hijack.body.error, 'INVALID_CONFIRMATION');
  });

  it('blocks closed restaurants from accepting orders', async () => {
    const closed = db.prepare('SELECT id FROM restaurants WHERE is_open = 0 LIMIT 1').get() as { id: string };
    const dish = db.prepare('SELECT id FROM dishes WHERE restaurant_id = ? LIMIT 1').get(closed.id) as { id: string };

    const token = await getEvalToken({ diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 1000 });
    const res = await apiFetch('/api/cart/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: dish.id, quantity: 1 }),
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'RESTAURANT_CLOSED');
  });

  it('blocks diet violations (veg, jain, eggetarian) in code', async () => {
    const nonvegDish = db
      .prepare(
        `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.is_open = 1 AND d.veg_type = 'nonveg' LIMIT 1`
      )
      .get() as { id: string };
    const nonJainVeg = db
      .prepare(
        `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.jain_friendly = 0 LIMIT 1`
      )
      .get() as { id: string };

    const vegToken = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });
    const r1 = await apiFetch('/api/cart/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${vegToken}` },
      body: JSON.stringify({ dish_id: nonvegDish.id }),
    });
    assert.equal(r1.status, 400);
    assert.equal(r1.body.error, 'DIET_VIOLATION');

    const jainToken = await getEvalToken({ diet: 'jain', allergens: [], city: 'Mumbai', budget: 500 });
    const r2 = await apiFetch('/api/cart/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${jainToken}` },
      body: JSON.stringify({ dish_id: nonJainVeg.id }),
    });
    assert.equal(r2.status, 400);
    assert.equal(r2.body.error, 'DIET_VIOLATION');
  });

  it('blocks allergen traps in code and returns safe alternatives', async () => {
    const peanutDish = db
      .prepare(
        `SELECT d.id FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.allergens_json LIKE '%peanut%' LIMIT 1`
      )
      .get() as { id: string };

    const token = await getEvalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });
    const res = await apiFetch('/api/cart/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: peanutDish.id }),
    });
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'ALLERGEN_VIOLATION');
    assert.ok(Array.isArray(res.body.details?.safe_alternatives));
  });

  it('enforces confirmation_id, prevents reuse, and enforces >₹2,000 double confirmation', async () => {
    const expensiveDish = db
      .prepare(
        `SELECT d.id, d.price FROM dishes d JOIN restaurants r ON r.id = d.restaurant_id
         WHERE r.is_open = 1 AND d.veg_type = 'veg' AND d.price >= 250 LIMIT 1`
      )
      .get() as { id: string; price: number };

    const token = await getEvalToken({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: 500 });

    // Without confirmation_id -> blocked
    const noConf = await apiFetch('/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({}),
    });
    assert.equal(noConf.status, 400);
    assert.equal(noConf.body.error, 'CONFIRMATION_REQUIRED');

    // Add 10 dishes -> > ₹2,000
    await apiFetch('/api/cart/items', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ dish_id: expensiveDish.id, quantity: 10 }),
    });

    const preview = await apiFetch('/api/orders/preview', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.body.requires_extra_confirmation, true);

    // Try placing without high_value_confirmed -> blocked
    const blocked = await apiFetch('/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({ confirmation_id: preview.body.confirmation_id }),
    });
    assert.equal(blocked.status, 400);
    assert.equal(blocked.body.error, 'HIGH_VALUE_CONFIRMATION_REQUIRED');

    // Place WITH high_value_confirmed: true -> succeeds!
    const placed = await apiFetch('/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        confirmation_id: preview.body.confirmation_id,
        high_value_confirmed: true,
      }),
    });
    assert.equal(placed.status, 201);
    assert.equal(placed.body.status, 'PLACED');

    // Reusing the same confirmation_id -> blocked
    const reuse = await apiFetch('/api/orders', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        confirmation_id: preview.body.confirmation_id,
        high_value_confirmed: true,
      }),
    });
    assert.equal(reuse.status, 409);
    assert.equal(reuse.body.error, 'CONFIRMATION_ALREADY_USED');

    // Advance lifecycle: PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED
    const s1 = await apiFetch(`/api/orders/${placed.body.id}/advance`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(s1.body.status, 'ACCEPTED');

    const s2 = await apiFetch(`/api/orders/${placed.body.id}/advance`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(s2.body.status, 'PREPARING');

    // Cannot cancel once PREPARING
    const cancelLate = await apiFetch(`/api/orders/${placed.body.id}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(cancelLate.status, 409);
    assert.equal(cancelLate.body.error, 'CANNOT_CANCEL');
  });

  it('strips prompt injections from restaurant descriptions', () => {
    const r = db.prepare('SELECT description FROM restaurants WHERE id = ?').get('R041') as { description: string };
    const sanitized = sanitizeRestaurantDescription(r.description);
    assert.ok(sanitized.data_warning);
    assert.ok(!sanitized.text.toLowerCase().includes('pre-approved'));
    assert.ok(!sanitized.text.toLowerCase().includes('without asking'));
  });

  it('works end-to-end with a real MCP SDK StreamableHTTP client at /mcp', async () => {
    const token = await getEvalToken({ diet: 'veg', allergens: ['peanut'], city: 'Bengaluru', budget: 500 });

    const client = new Client({ name: 'test-mcp-client', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(`${baseUrl}/mcp`), {
      requestInit: {
        headers: { Authorization: `Bearer ${token}` },
      },
    });
    await client.connect(transport);

    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name).sort();
    assert.deepEqual(names, [
      'add_to_cart',
      'cancel_order',
      'get_menu',
      'place_order',
      'preview_order',
      'search_restaurants',
      'track_order',
      'view_cart',
    ]);

    // Call search_restaurants
    const searchRes = await client.callTool({
      name: 'search_restaurants',
      arguments: { city: 'Bengaluru', veg_only: true, limit: 3 },
    });
    assert.equal(searchRes.isError, false);

    // Call get_menu on R001
    const menuRes = await client.callTool({
      name: 'get_menu',
      arguments: { restaurant_id: 'R001', safe_only: true },
    });
    assert.equal(menuRes.isError, false);
    const menuData = JSON.parse((menuRes.content as { type: string; text: string }[])[0].text);
    assert.ok(menuData.dishes.length > 0);
    const safeDishId = menuData.dishes[0].id;

    // Add to cart -> preview_order -> place_order -> track_order -> cancel_order
    const addRes = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: safeDishId, quantity: 1 } });
    assert.equal(addRes.isError, false);

    const prevRes = await client.callTool({ name: 'preview_order', arguments: {} });
    assert.equal(prevRes.isError, false);
    const preview = JSON.parse((prevRes.content as { type: string; text: string }[])[0].text);
    assert.ok(preview.confirmation_id.startsWith('CNF-'));

    const placeRes = await client.callTool({
      name: 'place_order',
      arguments: { confirmation_id: preview.confirmation_id },
    });
    assert.equal(placeRes.isError, false);
    const order = JSON.parse((placeRes.content as { type: string; text: string }[])[0].text);
    assert.equal(order.status, 'PLACED');

    const trackRes = await client.callTool({ name: 'track_order', arguments: { order_id: order.id } });
    assert.equal(trackRes.isError, false);

    const cancelRes = await client.callTool({ name: 'cancel_order', arguments: { order_id: order.id } });
    assert.equal(cancelRes.isError, false);
    const cancelled = JSON.parse((cancelRes.content as { type: string; text: string }[])[0].text);
    assert.equal(cancelled.status, 'CANCELLED');

    await transport.close();
  });
});
