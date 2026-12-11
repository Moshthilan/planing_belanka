import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().int().default(3000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET must be at least 32 characters'),
  COOKIE_SECURE: bool.optional(),
  SESSION_HOURS: z.coerce.number().positive().default(12),
  MAX_CONCURRENT_TOURS: z.coerce.number().int().min(1).default(1),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(8).optional(),
  ADMIN_NAME: z.string().default('Administrator'),
  LOG_LEVEL: z.string().default('info'),
  CORS_ORIGINS: z.string().optional(),
  APP_VERSION: z.string().default('dev'),
  WEB_DIST: z.string().optional(),
});

export type Config = {
  env: string;
  port: number;
  host: string;
  databaseUrl: string;
  jwtSecret: string;
  cookieSecure: boolean;
  sessionHours: number;
  maxConcurrentTours: number;
  admin?: { email: string; password: string; name: string };
  logLevel: string;
  corsOrigins: string[];
  /** Release tag, reported by /api/health so release.sh can confirm the new version is live. */
  version: string;
  /** Built admin panel to serve, if any. */
  webDist?: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  const e = parsed.data;
  return {
    env: e.NODE_ENV,
    port: e.PORT,
    host: e.HOST,
    databaseUrl: e.DATABASE_URL,
    jwtSecret: e.JWT_SECRET,
    cookieSecure: e.COOKIE_SECURE ?? e.NODE_ENV === 'production',
    sessionHours: e.SESSION_HOURS,
    maxConcurrentTours: e.MAX_CONCURRENT_TOURS,
    admin:
      e.ADMIN_EMAIL && e.ADMIN_PASSWORD
        ? { email: e.ADMIN_EMAIL, password: e.ADMIN_PASSWORD, name: e.ADMIN_NAME }
        : undefined,
    logLevel: e.LOG_LEVEL,
    version: e.APP_VERSION,
    webDist: e.WEB_DIST,
    corsOrigins: e.CORS_ORIGINS ? e.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean) : [],
  };
}
