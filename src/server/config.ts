import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.9716, lng: 77.5946, defaultAddress: '100 Feet Road, Indiranagar, Bengaluru' },
  Mumbai: { lat: 19.076, lng: 72.8777, defaultAddress: 'Linking Road, Bandra West, Mumbai' },
  Delhi: { lat: 28.6139, lng: 77.209, defaultAddress: 'Connaught Place, Block B, New Delhi' },
  Hyderabad: { lat: 17.385, lng: 78.4867, defaultAddress: 'Road No. 36, Jubilee Hills, Hyderabad' },
  Chennai: { lat: 13.0827, lng: 80.2707, defaultAddress: 'Khader Nawaz Khan Road, Nungambakkam, Chennai' },
  Pune: { lat: 18.5204, lng: 73.8567, defaultAddress: 'Lane 7, Koregaon Park, Pune' },
};

export const config = {
  port: Number(process.env.PORT ?? 3000),
  dbPath:
    process.env.DB_PATH ??
    (process.env.VERCEL ? '/tmp/twiggy.db' : path.resolve(process.cwd(), 'twiggy.db')),
  datasetDir:
    process.env.DATASET_DIR ??
    path.resolve(process.cwd(), '1797832421911-twiggy_genie_v1/twiggy_genie_v1'),
  orderSimIntervalMs: Number(process.env.ORDER_SIM_INTERVAL_MS ?? 10000),
  confirmationTtlMs: Number(process.env.CONFIRMATION_TTL_MS ?? 5 * 60 * 1000),
  sessionTtlMs: Number(process.env.SESSION_TTL_MS ?? 30 * 24 * 60 * 60 * 1000),
  highValueThreshold: 2000,
  deliveryFeeBase: 25,
  deliveryFeePerKm: 6,
  taxRate: 0.05,
  openRouterApiKey: process.env.OPENROUTER_API_KEY ?? '',
  openRouterModel: process.env.OPENROUTER_MODEL ?? 'google/gemini-2.0-flash-001',
  openRouterSiteUrl: process.env.OPENROUTER_SITE_URL ?? 'http://localhost:3000',
  openRouterAppName: process.env.OPENROUTER_APP_NAME ?? 'Twiggy Genie',
};

export function getCityCoords(city: string): { lat: number; lng: number; defaultAddress: string } {
  const key = Object.keys(CITY_COORDS).find((c) => c.toLowerCase() === city.trim().toLowerCase());
  return key ? CITY_COORDS[key] : CITY_COORDS.Bengaluru;
}

export function normalizeCity(city: string): string {
  const key = Object.keys(CITY_COORDS).find((c) => c.toLowerCase() === city.trim().toLowerCase());
  return key ?? city.trim();
}
