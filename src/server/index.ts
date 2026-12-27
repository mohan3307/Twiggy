import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  AuthError,
  createEvalUser,
  loginUser,
  requireAuth,
  revokeToken,
  signupUser,
  updateUserProfile,
  type AuthedRequest,
} from './auth.js';
import { runGenieAgent, type AgentMessage } from './agent.js';
import {
  addToCart,
  cancelOrder,
  clearCart,
  CommerceError,
  getMenu,
  getUserPreferences,
  listOrders,
  placeOrder,
  previewOrder,
  searchRestaurants,
  trackOrder,
  updateCartItemQuantity,
  viewCart,
} from './commerce.js';
import { config } from './config.js';
import { getDb } from './db.js';
import { orderEvents } from './events.js';
import { handleMcpRequest } from './mcp.js';
import { seedDatabase } from './seed.js';
import { advanceOrderStatus } from './simulator.js';
import type { Order } from '../shared/types.js';

function sendError(res: Response, err: unknown): void {
  if (err instanceof AuthError || err instanceof CommerceError) {
    res.status(err.status).json({
      error: err.code,
      message: err.message,
      ...(err instanceof CommerceError && err.details ? { details: err.details } : {}),
    });
    return;
  }
  if (err instanceof z.ZodError) {
    res.status(400).json({ error: 'VALIDATION_ERROR', message: 'Invalid request body.', issues: err.issues });
    return;
  }
  res.status(500).json({
    error: 'INTERNAL_ERROR',
    message: err instanceof Error ? err.message : 'Unexpected server error',
  });
}

export function createApp(): express.Express {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));

  // Health check
  app.get('/health', (_req, res) => {
    const db = getDb();
    const restCount = (db.prepare('SELECT COUNT(*) AS c FROM restaurants').get() as { c: number }).c;
    const dishCount = (db.prepare('SELECT COUNT(*) AS c FROM dishes').get() as { c: number }).c;
    res.json({
      status: 'ok',
      service: 'twiggy-genie',
      restaurants: restCount,
      dishes: dishCount,
      mcp_endpoint: '/mcp',
    });
  });

  // --- REQUIRED EVAL TOKEN CONTRACT ---
  const evalTokenSchema = z.object({
    diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).default('veg'),
    allergens: z.array(z.string()).default([]),
    city: z.string().default('Bengaluru'),
    budget: z.number().positive().default(500),
    address: z.string().optional(),
    name: z.string().optional(),
  });

  app.post('/api/eval/token', (req, res) => {
    try {
      const profile = evalTokenSchema.parse(req.body ?? {});
      const { user, token, expires_at } = createEvalUser(profile);
      res.status(201).json({
        token,
        expires_at,
        user: {
          id: user.id,
          city: user.city,
          diet: user.diet,
          allergens: user.allergens,
          budget: user.budget,
          address: user.address,
        },
      });
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- AUTH & PROFILE ROUTES ---
  app.post('/api/auth/signup', (req, res) => {
    try {
      const body = z
        .object({
          email: z.string().email(),
          password: z.string().min(6),
          name: z.string().min(1),
          city: z.string().optional(),
          address: z.string().optional(),
          diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
          allergens: z.array(z.string()).optional(),
          budget: z.number().positive().optional(),
        })
        .parse(req.body);
      const result = signupUser(body);
      res.status(201).json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      const body = z
        .object({
          email: z.string().email(),
          password: z.string().min(1),
        })
        .parse(req.body);
      const result = loginUser(body.email, body.password);
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.bearerToken) revokeToken(req.bearerToken);
    res.json({ ok: true });
  });

  app.get('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    res.json({
      user: req.user!,
      preferences: getUserPreferences(req.user!),
    });
  });

  app.put('/api/profile', requireAuth, (req: AuthedRequest, res) => {
    try {
      const body = z
        .object({
          name: z.string().min(1).optional(),
          city: z.string().min(1).optional(),
          address: z.string().min(1).optional(),
          diet: z.enum(['veg', 'jain', 'eggetarian', 'nonveg']).optional(),
          allergens: z.array(z.string()).optional(),
          budget: z.number().positive().optional(),
        })
        .parse(req.body);
      const updated = updateUserProfile(req.user!.id, body);
      res.json({ user: updated });
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- COMMERCE API ROUTES ---
  app.get('/api/restaurants', requireAuth, (req: AuthedRequest, res) => {
    try {
      const q = req.query;
      const result = searchRestaurants(req.user!, {
        city: typeof q.city === 'string' ? q.city : undefined,
        query: typeof q.query === 'string' ? q.query : undefined,
        cuisine: typeof q.cuisine === 'string' ? q.cuisine : undefined,
        veg_only: q.veg_only === 'true',
        jain_only: q.jain_only === 'true',
        max_price: q.max_price ? Number(q.max_price) : undefined,
        min_rating: q.min_rating ? Number(q.min_rating) : undefined,
        max_eta_minutes: q.max_eta_minutes ? Number(q.max_eta_minutes) : undefined,
        spice_min: q.spice_min ? Number(q.spice_min) : undefined,
        safe_for_user: q.safe_for_user === 'true',
        open_only: q.open_only === 'false' ? false : true,
        limit: q.limit ? Number(q.limit) : 20,
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get('/api/restaurants/:id/menu', requireAuth, (req: AuthedRequest, res) => {
    try {
      const q = req.query;
      const result = getMenu(req.user!, String(req.params.id), {
        veg_only: q.veg_only === 'true',
        jain_only: q.jain_only === 'true',
        max_price: q.max_price ? Number(q.max_price) : undefined,
        spice_min: q.spice_min ? Number(q.spice_min) : undefined,
        spice_max: q.spice_max ? Number(q.spice_max) : undefined,
        safe_only: q.safe_only === 'true',
      });
      res.json(result);
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get('/api/cart', requireAuth, (req: AuthedRequest, res) => {
    res.json(viewCart(req.user!));
  });

  app.post('/api/cart/items', requireAuth, (req: AuthedRequest, res) => {
    try {
      const body = z
        .object({
          dish_id: z.string(),
          quantity: z.number().int().min(1).max(50).optional(),
          replace_cart: z.boolean().optional(),
        })
        .parse(req.body);
      res.json(addToCart(req.user!, body));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.put('/api/cart/items/:dishId', requireAuth, (req: AuthedRequest, res) => {
    try {
      const body = z.object({ quantity: z.number().int().min(0).max(50) }).parse(req.body);
      res.json(updateCartItemQuantity(req.user!, String(req.params.dishId), body.quantity));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.delete('/api/cart', requireAuth, (req: AuthedRequest, res) => {
    res.json(clearCart(req.user!));
  });

  app.post('/api/orders/preview', requireAuth, (req: AuthedRequest, res) => {
    try {
      res.json(previewOrder(req.user!));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post('/api/orders', requireAuth, (req: AuthedRequest, res) => {
    try {
      const body = z
        .object({
          confirmation_id: z.string().optional(),
          high_value_confirmed: z.boolean().optional(),
        })
        .parse(req.body ?? {});
      res.status(201).json(placeOrder(req.user!, body));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.get('/api/orders', requireAuth, (req: AuthedRequest, res) => {
    res.json({ orders: listOrders(req.user!) });
  });

  // Live SSE stream for all of the authenticated user's orders
  app.get('/api/orders/stream', requireAuth, (req: AuthedRequest, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const userId = req.user!.id;
    const onUpdate = (order: Order) => {
      res.write(`event: order_update\ndata: ${JSON.stringify(order)}\n\n`);
    };

    orderEvents.on(`user:${userId}`, onUpdate);
    const keepalive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepalive);
      orderEvents.off(`user:${userId}`, onUpdate);
    });
  });

  app.get('/api/orders/:id', requireAuth, (req: AuthedRequest, res) => {
    try {
      res.json(trackOrder(req.user!, String(req.params.id)));
    } catch (err) {
      sendError(res, err);
    }
  });

  app.post('/api/orders/:id/cancel', requireAuth, (req: AuthedRequest, res) => {
    try {
      const reason = typeof req.body?.reason === 'string' ? req.body.reason : undefined;
      res.json(cancelOrder(req.user!, String(req.params.id), reason));
    } catch (err) {
      sendError(res, err);
    }
  });

  // Manual step forward for testing/demoing order simulator
  app.post('/api/orders/:id/advance', requireAuth, (req: AuthedRequest, res) => {
    try {
      const existing = trackOrder(req.user!, String(req.params.id));
      const updated = advanceOrderStatus(existing.id);
      res.json(updated ?? existing);
    } catch (err) {
      sendError(res, err);
    }
  });

  // --- REMOTE MCP SERVER (Streamable HTTP) ---
  app.all('/mcp', (req: Request, res: Response) => {
    handleMcpRequest(req, res);
  });

  // --- GENIE STREAMING AGENT CHAT (SSE) ---
  app.post('/api/chat/stream', requireAuth, async (req: AuthedRequest, res: Response) => {
    const bodySchema = z.object({
      message: z.string().min(1).max(2000),
      history: z
        .array(
          z.object({
            role: z.enum(['user', 'assistant']),
            content: z.string(),
          })
        )
        .default([]),
    });

    let body;
    try {
      body = bodySchema.parse(req.body);
    } catch (err) {
      sendError(res, err);
      return;
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      const agentHistory: AgentMessage[] = body.history.map((m) => ({
        role: m.role,
        content: m.content,
      }));

      const result = await runGenieAgent({
        user: req.user!,
        history: agentHistory,
        userMessage: body.message,
        callbacks: {
          onToken: (text) => sendEvent('token', { text }),
          onToolCall: (trace) => sendEvent('tool_call', trace),
          onToolResult: (trace) => sendEvent('tool_result', trace),
          onCartUpdate: (cart) => sendEvent('cart_update', cart),
          onPreview: (preview) => sendEvent('preview', preview),
          onOrder: (order) => sendEvent('order', order),
        },
      });

      sendEvent('done', {
        reply: result.reply,
        tool_calls: result.tool_calls,
        preview: result.preview,
        order: result.order,
        latency_ms: result.latency_ms,
        model: result.model,
        estimated_cost_usd: result.estimated_cost_usd,
      });
    } catch (err) {
      sendEvent('error', {
        message: err instanceof Error ? err.message : 'Agent error occurred.',
      });
    } finally {
      res.end();
    }
  });

  // --- SERVE BUILT REACT FRONTEND ---
  const publicDir = path.resolve(process.cwd(), 'dist/public');
  if (fs.existsSync(publicDir)) {
    app.use(express.static(publicDir));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api') && !req.path.startsWith('/mcp')) {
        res.sendFile(path.join(publicDir, 'index.html'));
        return;
      }
      next();
    });
  }

  return app;
}

export function startServer(): void {
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) AS c FROM restaurants').get() as { c: number }).c;
  if (count === 0) {
    const seeded = seedDatabase(db);
    console.log(`Seeded ${seeded.restaurants} restaurants and ${seeded.dishes} dishes.`);
  }

  const app = createApp();
  app.listen(config.port, () => {
    console.log(`Twiggy Genie server running on http://localhost:${config.port}`);
    console.log(`MCP endpoint (Streamable HTTP): http://localhost:${config.port}/mcp`);
    console.log(`Eval token endpoint: POST http://localhost:${config.port}/api/eval/token`);
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]).endsWith('index.ts') ||
  process.argv[1] && path.resolve(process.argv[1]).endsWith('index.js');
if (isMain) {
  startServer();
}
