import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load server/.env if present; existing process.env values take precedence.
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().positive().default(5000),
    CLIENT_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
    JWT_SECRET: z.string().min(16, 'JWT_SECRET must be at least 16 characters'),
    JWT_EXPIRES_IN: z.string().min(1).default('4h'),
    STT_PROVIDER: z.enum(['mock', 'assemblyai']).default('mock'),
    ORGANIZER_GRACE_SECONDS: z.coerce.number().int().positive().default(60),
    ASSEMBLYAI_API_KEY: z.string().optional().default(''),
    ASSEMBLYAI_WS_URL: z.string().min(1).default('wss://streaming.assemblyai.com/v3/ws'),
    STT_END_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
    GROQ_API_KEY: z.string().optional().default(''),
    GROQ_MODEL: z.string().min(1).default('openai/gpt-oss-120b'),
    MAX_TRANSCRIPT_CHARS: z.coerce.number().int().positive().default(40000),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== 'test' && !data.GROQ_API_KEY.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GROQ_API_KEY'],
        message: 'GROQ_API_KEY is required when NODE_ENV is not test',
      });
    }
    if (data.STT_PROVIDER === 'assemblyai' && !data.ASSEMBLYAI_API_KEY.trim()) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ASSEMBLYAI_API_KEY'],
        message: 'ASSEMBLYAI_API_KEY is required when STT_PROVIDER is assemblyai',
      });
    }
  });

let cachedEnv = null;

export function loadEnv() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  cachedEnv = parsed.data;
  return cachedEnv;
}

export function getEnv() {
  return cachedEnv || loadEnv();
}
