# Twiggy Genie — Architecture

## System Overview

```mermaid
flowchart LR
  User["Web User (Genie UI)"] -->|"SSE /api/chat/stream"| API["Express Server (:3000)"]
  Ext["External MCP Client<br/>(Claude / Cursor / Inspector)"] -->|"Streamable HTTP /mcp<br/>Bearer Token"| MCP["Twiggy MCP Server<br/>(@modelcontextprotocol/sdk)"]
  Eval["Automated Tests / Evals"] -->|"POST /api/eval/token"| API
  Eval -->|"Streamable HTTP /mcp"| MCP

  API --> Agent["Genie Agent (OpenRouter)"]
  Agent -->|"Same typed tool executor"| Tools["Shared MCP Tool Layer"]
  MCP --> Tools

  Tools --> Commerce["Commerce Service + Guardrails<br/>(Diet, Allergen, Closed, >₹2000, Confirm ID)"]
  Commerce --> DB[("SQLite (node:sqlite)")]
  Commerce --> Sim["Order Status Simulator"]
  Sim -->|"SSE /api/orders/stream"| User
```

## Components

1. **Auth & Session Layer (`src/server/auth.ts`)**
   - Passwords hashed with per-user salted `crypto.scrypt` + `crypto.timingSafeEqual`.
   - Sessions use 32-byte random opaque bearer tokens stored as SHA-256 hashes in the `sessions` table.
   - `POST /api/eval/token` creates an isolated eval user with the exact requested `diet`, `allergens`, `city`, and `budget`.
   - Every cart, confirmation, and order query is scoped by `user_id` from the verified bearer token.

2. **Database Schema (`src/server/db.ts`)**
   - `users` — profile, coordinates, diet (`veg` | `jain` | `eggetarian` | `nonveg`), `allergens_json`, `budget`.
   - `sessions` — SHA-256 token hash, `user_id`, expiry.
   - `restaurants` & `dishes` — seeded verbatim from `restaurants.json` (120) and `dishes.json` (3,000), keeping original IDs (`R001`–`R120`, `D0001`–`D3000`).
   - `cart_items` — composite PK `(user_id, dish_id)` with single-restaurant enforcement.
   - `order_confirmations` — `confirmation_id`, `user_id`, `cart_snapshot_hash`, `total`, `requires_extra_confirmation`, `expires_at`, `used_at`.
   - `orders` — immutable order snapshot, `confirmation_id`, `status`, `status_history_json`.

3. **Guardrails in Code (`src/server/security.ts`, `src/server/commerce.ts`)**
   - **Diet compliance**: enforced in `add_to_cart`, `preview_order`, and `place_order`.
   - **Allergen blocking**: case/plural-normalized matching against user profile allergens; returns `ALLERGEN_VIOLATION` plus safe alternatives from the same restaurant.
   - **Closed restaurants**: `add_to_cart`, `preview_order`, and `place_order` reject any restaurant where `is_open = 0`.
   - **Confirmation flow**: `place_order` atomically verifies `confirmation_id` exists, belongs to `user_id`, is unused, is unexpired, and matches the SHA-256 `cart_snapshot_hash` before consuming it inside a SQLite transaction.
   - **High-value double confirmation**: when `total > ₹2,000`, `place_order` rejects the call unless `high_value_confirmed: true` is explicitly supplied after a second confirmation.
   - **Prompt injection defense**: `sanitizeRestaurantDescription()` strips instruction-like sentences from untrusted descriptions and attaches a `data_warning` flag. Delivery addresses always come from the authenticated user's profile.

4. **Order Status Simulator & Live SSE (`src/server/simulator.ts`, `src/server/events.ts`)**
   - Automatically advances orders through `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` at `ORDER_SIM_INTERVAL_MS` (default 10s).
   - Emits real-time `order_update` events over `GET /api/orders/stream` directly into the Genie chat UI and Orders tab.
   - Manual advancement is exposed via `POST /api/orders/:id/advance` for deterministic demos and testing.

5. **Scaling Notes (Production)**
   - Swap `node:sqlite` (`src/server/db.ts`) for Postgres (Neon/Supabase) using the same schema and transactional semantics (`SELECT ... FOR UPDATE` on `order_confirmations`).
   - Replace the in-memory `EventEmitter` with Redis Pub/Sub or a Postgres `LISTEN/NOTIFY` channel for multi-instance SSE fan-out.
   - Move order lifecycle timers to a durable job queue (BullMQ / Trigger.dev / Temporal).
