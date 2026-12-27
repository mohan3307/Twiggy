import type { Request, Response, NextFunction } from 'express';
import { config, getCityCoords, normalizeCity } from './config.js';
import { getDb } from './db.js';
import {
  generateId,
  generateOpaqueToken,
  hashPassword,
  hashToken,
  verifyPassword,
} from './security.js';
import type { Diet, UserProfile } from '../shared/types.js';

interface DbUserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: Diet;
  allergens_json: string;
  budget: number;
  is_eval_user: number;
  created_at: string;
}

export function rowToUserProfile(row: DbUserRow): UserProfile {
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    diet: row.diet,
    allergens: JSON.parse(row.allergens_json || '[]'),
    budget: row.budget,
    created_at: row.created_at,
  };
}

export function getUserById(userId: string): UserProfile | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as DbUserRow | undefined;
  return row ? rowToUserProfile(row) : null;
}

export function createSessionForUser(userId: string): { token: string; expires_at: string } {
  const db = getDb();
  const token = generateOpaqueToken();
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + config.sessionTtlMs).toISOString();
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).run(tokenHash, userId, expiresAt, now.toISOString());
  return { token, expires_at: expiresAt };
}

export function verifyBearerToken(token: string): UserProfile | null {
  if (!token) return null;
  const db = getDb();
  const tokenHash = hashToken(token);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at AS session_expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (DbUserRow & { session_expires_at: string }) | undefined;

  if (!row) return null;
  if (new Date(row.session_expires_at).getTime() <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  return rowToUserProfile(row);
}

export function revokeToken(token: string): void {
  const db = getDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function signupUser(params: {
  email: string;
  password: string;
  name: string;
  city?: string;
  address?: string;
  diet?: Diet;
  allergens?: string[];
  budget?: number;
}): { user: UserProfile; token: string; expires_at: string } {
  const db = getDb();
  const email = params.email.trim().toLowerCase();
  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
  if (existing) {
    throw new AuthError('EMAIL_EXISTS', 'An account with this email already exists.', 409);
  }

  const city = normalizeCity(params.city || 'Bengaluru');
  const coords = getCityCoords(city);
  const id = generateId('usr');
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, budget, is_eval_user, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
  `).run(
    id,
    email,
    hashPassword(params.password),
    params.name.trim(),
    city,
    params.address?.trim() || coords.defaultAddress,
    coords.lat,
    coords.lng,
    params.diet ?? 'veg',
    JSON.stringify((params.allergens ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean)),
    params.budget ?? 500,
    now
  );

  const user = getUserById(id)!;
  const session = createSessionForUser(id);
  return { user, ...session };
}

export function loginUser(
  email: string,
  password: string
): { user: UserProfile; token: string; expires_at: string } {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(email.trim().toLowerCase()) as DbUserRow | undefined;

  if (!row || !verifyPassword(password, row.password_hash)) {
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }

  const user = rowToUserProfile(row);
  const session = createSessionForUser(row.id);
  return { user, ...session };
}

export function createEvalUser(profile: {
  diet?: Diet;
  allergens?: string[];
  city?: string;
  budget?: number;
  address?: string;
  name?: string;
}): { user: UserProfile; token: string; expires_at: string } {
  const db = getDb();
  const id = generateId('eval');
  const city = normalizeCity(profile.city || 'Bengaluru');
  const coords = getCityCoords(city);
  const email = `${id}@eval.twiggy.local`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, budget, is_eval_user, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id,
    email,
    hashPassword(generateOpaqueToken()),
    profile.name?.trim() || `Eval User (${city})`,
    city,
    profile.address?.trim() || coords.defaultAddress,
    coords.lat,
    coords.lng,
    profile.diet ?? 'veg',
    JSON.stringify((profile.allergens ?? []).map((a) => a.trim().toLowerCase()).filter(Boolean)),
    typeof profile.budget === 'number' && profile.budget > 0 ? profile.budget : 500,
    now
  );

  const user = getUserById(id)!;
  const session = createSessionForUser(id);
  return { user, ...session };
}

export function updateUserProfile(
  userId: string,
  patch: {
    name?: string;
    city?: string;
    address?: string;
    diet?: Diet;
    allergens?: string[];
    budget?: number;
  }
): UserProfile {
  const db = getDb();
  const current = getUserById(userId);
  if (!current) {
    throw new AuthError('NOT_FOUND', 'User not found.', 404);
  }
  const city = patch.city ? normalizeCity(patch.city) : current.city;
  const coords = getCityCoords(city);
  const address = patch.address?.trim() || (patch.city ? coords.defaultAddress : current.address);
  const allergens = patch.allergens
    ? patch.allergens.map((a) => a.trim().toLowerCase()).filter(Boolean)
    : current.allergens;

  db.prepare(`
    UPDATE users
    SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, budget = ?
    WHERE id = ?
  `).run(
    patch.name?.trim() || current.name,
    city,
    address,
    coords.lat,
    coords.lng,
    patch.diet ?? current.diet,
    JSON.stringify(allergens),
    patch.budget ?? current.budget,
    userId
  );

  return getUserById(userId)!;
}

export class AuthError extends Error {
  constructor(
    public code: string,
    message: string,
    public status: number = 400
  ) {
    super(message);
    this.name = 'AuthError';
  }
}

export interface AuthedRequest extends Request {
  user?: UserProfile;
  bearerToken?: string;
}

export function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    return auth.slice(7).trim();
  }
  // Allow query token ONLY for EventSource (SSE) endpoints where browsers cannot set Authorization header
  if (typeof req.query.token === 'string' && req.path.includes('/stream')) {
    return req.query.token.trim();
  }
  return null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Missing Bearer token.' });
    return;
  }
  const user = verifyBearerToken(token);
  if (!user) {
    res.status(401).json({ error: 'UNAUTHORIZED', message: 'Invalid or expired Bearer token.' });
    return;
  }
  req.user = user;
  req.bearerToken = token;
  next();
}
