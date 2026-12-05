export interface AppConfig {
  port: number;
  corsOrigin: string;
  databaseUrl: string;
  redis: { host: string; port: number };
  orders: {
    paymentTtlSeconds: number;
    expirationSweepIntervalMs: number;
    expirationBatchSize: number;
  };
  outbox: { pollIntervalMs: number; batchSize: number };
  email: {
    smtpHost: string;
    smtpPort: number;
    from: string;
    failureRate: number;
    maxAttempts: number;
  };
  refunds: { failureRate: number; processingDelayMs: number; maxAttempts: number };
}

export const APP_CONFIG = Symbol('APP_CONFIG');

function int(env: NodeJS.ProcessEnv, key: string, fallback: number, min = 0): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min) {
    throw new Error(`Invalid configuration: ${key} must be an integer >= ${min}, got "${raw}"`);
  }
  return value;
}

function rate(env: NodeJS.ProcessEnv, key: string, fallback: number): number {
  const raw = env[key];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  if (Number.isNaN(value) || value < 0 || value > 1) {
    throw new Error(`Invalid configuration: ${key} must be a number between 0 and 1, got "${raw}"`);
  }
  return value;
}

/** Reads and validates configuration once at start-up, so a bad value fails fast instead of at first use. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  return {
    port: int(env, 'PORT', 3000, 1),
    corsOrigin: env.CORS_ORIGIN ?? 'http://localhost:5173',
    databaseUrl: env.DATABASE_URL ?? 'postgres://fena:fena@localhost:5433/fena_orders',
    redis: {
      host: env.REDIS_HOST ?? 'localhost',
      port: int(env, 'REDIS_PORT', 6380, 1),
    },
    orders: {
      paymentTtlSeconds: int(env, 'ORDER_PAYMENT_TTL_SECONDS', 600, 1),
      expirationSweepIntervalMs: int(env, 'ORDER_EXPIRATION_SWEEP_INTERVAL_MS', 5000, 100),
      expirationBatchSize: int(env, 'ORDER_EXPIRATION_BATCH_SIZE', 100, 1),
    },
    outbox: {
      pollIntervalMs: int(env, 'OUTBOX_POLL_INTERVAL_MS', 1000, 50),
      batchSize: int(env, 'OUTBOX_BATCH_SIZE', 50, 1),
    },
    email: {
      // An IP, not "localhost": nodemailer resolves host names through DNS, which ignores the hosts file.
      smtpHost: env.SMTP_HOST ?? '127.0.0.1',
      smtpPort: int(env, 'SMTP_PORT', 1025, 1),
      from: env.EMAIL_FROM ?? 'Fena Shop <orders@fena-shop.test>',
      failureRate: rate(env, 'EMAIL_FAILURE_RATE', 0),
      maxAttempts: int(env, 'EMAIL_MAX_ATTEMPTS', 6, 1),
    },
    refunds: {
      failureRate: rate(env, 'REFUND_FAILURE_RATE', 0),
      processingDelayMs: int(env, 'REFUND_PROCESSING_DELAY_MS', 1500, 0),
      maxAttempts: int(env, 'REFUND_MAX_ATTEMPTS', 5, 1),
    },
  };
}
