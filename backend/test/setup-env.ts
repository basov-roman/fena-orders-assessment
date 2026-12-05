// Integration tests always use the dedicated test database (created by infra/postgres/init).
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://fena:fena@localhost:5433/fena_orders_test';
process.env.ORDER_PAYMENT_TTL_SECONDS = '600';
process.env.REFUND_PROCESSING_DELAY_MS = '0';
