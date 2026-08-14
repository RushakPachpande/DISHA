import './load-env.js';
import { z } from 'zod';

const envSchema = z.object({
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(16),
  JWT_EXPIRES_IN: z.string().default('15m'),
  PORT: z.coerce.number().default(3000),
  HOST: z.string().default('0.0.0.0'),
  UPLOAD_DIR: z.string().default('./uploads'),
  MEDIA_DIR: z.string().default('./media'),
  CORS_ORIGIN: z.string().default('http://localhost:5173,http://localhost:5174'),
  STUDENT_APP_URL: z.string().url().default('http://localhost:5173'),
  ADMIN_APP_URL: z.string().url().default('http://localhost:5174'),
  CORS_ALLOW_PRIVATE_NETWORK: z.coerce.boolean().default(true),
  ATTENDANCE_MAX_GPS_ACCURACY_M: z.coerce.number().default(100),
  OPENROUTER_API_KEY: z.string().optional(),
  OPENROUTER_MODEL: z.string().default('openrouter/free'),
  DEV_PRUNE_PASSWORD: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;
export const env: Env = envSchema.parse(process.env);
