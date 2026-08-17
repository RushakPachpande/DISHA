import path from 'node:path';
import { z } from 'zod';
import { apiRoot } from './load-env.js';

/** Parse env booleans without treating the string "false" as true. */
function envBool(defaultValue: boolean) {
  return z.preprocess((value) => {
    if (value === undefined || value === '') return defaultValue;
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
      if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
    }
    return defaultValue;
  }, z.boolean());
}

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default('15m'),
  PORT: z.coerce.number().default(3001),
  HOST: z.string().default('0.0.0.0'),
  MEDIA_DIR: z
    .string()
    .default('./media')
    .transform((value) => (path.isAbsolute(value) ? value : path.resolve(apiRoot, value))),
  CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:5174'),
  STUDENT_APP_URL: z.string().url().default('http://localhost:5173'),
  ADMIN_APP_URL: z.string().url().default('http://localhost:5174'),
  CORS_ALLOW_PRIVATE_NETWORK: z.coerce.boolean().default(true),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().default('openrouter/free'),
  DEV_PRUNE_PASSWORD: z.string().optional(),
  DB_MANAGE_ENABLED: envBool(false),
  DB_MANAGE_UPSTREAM: z.string().url().optional(),
  DB_MANAGE_STRIP_PREFIX: envBool(true),
  DB_MANAGE_BASIC_USER: z.string().min(1).default('dbadmin'),
  DB_MANAGE_BASIC_PASSWORD: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;
export const env: Env = envSchema.parse(process.env);
