import { getDb } from '../src/server/db.js';
import { seedDatabase } from '../src/server/seed.js';
import { createApp } from '../src/server/index.js';

let initialized = false;
const app = createApp();

function ensureSeeded(): void {
  if (initialized) return;
  const db = getDb();
  const count = (db.prepare('SELECT COUNT(*) AS c FROM restaurants').get() as { c: number }).c;
  if (count === 0) {
    seedDatabase(db);
  }
  initialized = true;
}

export default function handler(req: any, res: any) {
  ensureSeeded();
  return app(req, res);
}
