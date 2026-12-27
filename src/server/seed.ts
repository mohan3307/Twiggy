import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import { config, getCityCoords } from './config.js';
import { getDb } from './db.js';
import { hashPassword } from './security.js';

interface RawRestaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
}

interface RawDish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
}

export function seedDatabase(db: DatabaseSync, datasetDir: string = config.datasetDir): {
  restaurants: number;
  dishes: number;
} {
  const restaurantsPath = path.join(datasetDir, 'restaurants.json');
  const dishesPath = path.join(datasetDir, 'dishes.json');

  const restaurants: RawRestaurant[] = JSON.parse(fs.readFileSync(restaurantsPath, 'utf-8'));
  const dishes: RawDish[] = JSON.parse(fs.readFileSync(dishesPath, 'utf-8'));

  const upsertRestaurant = db.prepare(`
    INSERT INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      city = excluded.city,
      cuisine = excluded.cuisine,
      description = excluded.description,
      lat = excluded.lat,
      lng = excluded.lng,
      rating = excluded.rating,
      open_hours = excluded.open_hours,
      is_open = excluded.is_open,
      price_band = excluded.price_band
  `);

  const upsertDish = db.prepare(`
    INSERT INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, prep_minutes, rating)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      restaurant_id = excluded.restaurant_id,
      name = excluded.name,
      veg_type = excluded.veg_type,
      jain_friendly = excluded.jain_friendly,
      spice_level = excluded.spice_level,
      allergens_json = excluded.allergens_json,
      price = excluded.price,
      prep_minutes = excluded.prep_minutes,
      rating = excluded.rating
  `);

  db.exec('BEGIN');
  try {
    for (const r of restaurants) {
      upsertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band
      );
    }

    for (const d of dishes) {
      upsertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens ?? []),
        d.price,
        d.prep_minutes,
        d.rating
      );
    }

    // Seed one friendly demo user if not exists
    const existingDemo = db.prepare('SELECT id FROM users WHERE email = ?').get('demo@twiggy.in');
    if (!existingDemo) {
      const coords = getCityCoords('Bengaluru');
      db.prepare(`
        INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, budget, is_eval_user, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
      `).run(
        'user-demo-aarav',
        'demo@twiggy.in',
        hashPassword('twiggy123'),
        'Aarav Sharma',
        'Bengaluru',
        coords.defaultAddress,
        coords.lat,
        coords.lng,
        'veg',
        JSON.stringify(['peanut']),
        500,
        new Date().toISOString()
      );

      // Seed one past delivered order so G2 ("your usual") works immediately for demo user
      const sampleDish = db
        .prepare(
          `SELECT d.*, r.name AS restaurant_name FROM dishes d
           JOIN restaurants r ON r.id = d.restaurant_id
           WHERE r.city = 'Bengaluru' AND r.is_open = 1 AND d.veg_type = 'veg'
             AND d.allergens_json NOT LIKE '%peanut%' AND d.price <= 300
           LIMIT 1`
        )
        .get() as (RawDish & { restaurant_name: string }) | undefined;

      if (sampleDish) {
        const now = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
        const items = [
          {
            dish_id: sampleDish.id,
            name: sampleDish.name,
            restaurant_id: sampleDish.restaurant_id,
            restaurant_name: sampleDish.restaurant_name,
            veg_type: sampleDish.veg_type,
            jain_friendly: Boolean(sampleDish.jain_friendly),
            spice_level: sampleDish.spice_level,
            allergens: JSON.parse((sampleDish as unknown as { allergens_json: string }).allergens_json || '[]'),
            unit_price: sampleDish.price,
            quantity: 1,
            line_total: sampleDish.price,
            prep_minutes: sampleDish.prep_minutes,
          },
        ];
        const taxes = Math.round(sampleDish.price * 0.05 * 100) / 100;
        const deliveryFee = 35;
        const total = Math.round((sampleDish.price + taxes + deliveryFee) * 100) / 100;
        db.prepare(`
          INSERT OR IGNORE INTO orders (
            id, user_id, restaurant_id, restaurant_name, status, items_json,
            subtotal, delivery_fee, taxes, total, delivery_address, eta_minutes,
            confirmation_id, status_history_json, created_at, updated_at
          ) VALUES (?, ?, ?, ?, 'DELIVERED', ?, ?, ?, ?, ?, ?, ?, 'CNF-DEMO-SEED', ?, ?, ?)
        `).run(
          'ORD-DEMO01',
          'user-demo-aarav',
          sampleDish.restaurant_id,
          sampleDish.restaurant_name,
          JSON.stringify(items),
          sampleDish.price,
          deliveryFee,
          taxes,
          total,
          coords.defaultAddress,
          sampleDish.prep_minutes + 12,
          JSON.stringify([
            { status: 'PLACED', timestamp: now },
            { status: 'ACCEPTED', timestamp: now },
            { status: 'PREPARING', timestamp: now },
            { status: 'OUT_FOR_DELIVERY', timestamp: now },
            { status: 'DELIVERED', timestamp: now },
          ]),
          now,
          now
        );
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return { restaurants: restaurants.length, dishes: dishes.length };
}

// Allow running directly via `npm run seed`
const isDirect = process.argv[1] && path.resolve(process.argv[1]).endsWith('seed.ts');
if (isDirect) {
  const db = getDb();
  const counts = seedDatabase(db);
  console.log(`Seeded ${counts.restaurants} restaurants and ${counts.dishes} dishes.`);
}
