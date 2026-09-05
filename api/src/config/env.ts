import path from 'node:path';
import { z } from 'zod';
import { apiRoot } from './load-env.js';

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
  ALLOW_GLOBAL_CORS: z.coerce.boolean().default(false),
  DEV_PRUNE_PASSWORD: z.string().optional(),
  CLOUDBEAVER_UPSTREAM: z.string().url().default('http://127.0.0.1:8978'),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().min(1).default('openai/gpt-oss-20b:free'),
  REFLECTION_MATCH_THRESHOLD: z.coerce.number().min(0).max(100).default(70),
  REDIS_URL: z.string().min(1).optional(),
  API_MAX_CONCURRENT: z.coerce.number().int().positive().default(100),
});

export type Env = z.infer<typeof envSchema>;
export const env: Env = envSchema.parse(process.env);
