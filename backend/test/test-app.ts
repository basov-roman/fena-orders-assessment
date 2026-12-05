import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { loadDefaultSeed, seed } from '../src/database/seed/seed-loader';
import { configureApp } from '../src/main';
import { EmailMessage, EmailSender } from '../src/notifications/email-sender';
import { RefundGateway, RefundRequest } from '../src/orders/refund-gateway';

/** Records emails instead of sending them; can be told to fail the next N sends. */
export class FakeEmailSender extends EmailSender {
  sent: EmailMessage[] = [];
  failNext = 0;

  async send(message: EmailMessage): Promise<void> {
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('SMTP server unavailable (test)');
    }
    this.sent.push(message);
  }
}

export class FakeRefundGateway extends RefundGateway {
  calls: RefundRequest[] = [];
  failNext = 0;

  async refund(request: RefundRequest): Promise<{ providerReference: string }> {
    this.calls.push(request);
    if (this.failNext > 0) {
      this.failNext--;
      throw new Error('Refund provider unavailable (test)');
    }
    return { providerReference: `re_test_${request.idempotencyKey.slice(0, 8)}` };
  }
}

export interface TestContext {
  app: INestApplication;
  http: ReturnType<typeof request>;
  dataSource: DataSource;
  email: FakeEmailSender;
  refundGateway: FakeRefundGateway;
}

/** The real AppModule (same pipes/filters as production) with external providers replaced by fakes. */
export async function createTestApp(): Promise<TestContext> {
  const email = new FakeEmailSender();
  const refundGateway = new FakeRefundGateway();
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EmailSender)
    .useValue(email)
    .overrideProvider(RefundGateway)
    .useValue(refundGateway)
    .compile();

  const app = moduleRef.createNestApplication({ logger: false });
  configureApp(app);
  await app.init();
  return { app, http: request(app.getHttpServer()), dataSource: app.get(DataSource), email, refundGateway };
}

/** Fresh data before every test: wipes orders and reloads the bundled seed. */
export async function resetData(ctx: TestContext): Promise<void> {
  const { customers, products } = loadDefaultSeed();
  await seed(ctx.dataSource, customers, products, true);
  ctx.email.sent = [];
  ctx.email.failNext = 0;
  ctx.refundGateway.calls = [];
  ctx.refundGateway.failNext = 0;
}

export async function stockOf(ctx: TestContext, productId: string): Promise<number> {
  const [row] = await ctx.dataSource.query('SELECT in_stock FROM products WHERE id = $1', [productId]);
  return row.in_stock;
}

export async function customerCounters(ctx: TestContext, customerId: string) {
  const [row] = await ctx.dataSource.query(
    'SELECT completed_orders_count AS completed, abandoned_orders_count AS abandoned FROM customers WHERE id = $1',
    [customerId],
  );
  return row as { completed: number; abandoned: number };
}

export async function couponState(ctx: TestContext, customerId: string, code: string) {
  const [row] = await ctx.dataSource.query(
    'SELECT reserved_by_order_id, used_at FROM discount_coupons WHERE customer_id = $1 AND code = $2',
    [customerId, code],
  );
  return row as { reserved_by_order_id: string | null; used_at: Date | null };
}

export async function outboxEvents(ctx: TestContext, aggregateId: string) {
  return ctx.dataSource.query('SELECT type, payload FROM outbox_events WHERE aggregate_id = $1 ORDER BY created_at', [
    aggregateId,
  ]) as Promise<Array<{ type: string; payload: Record<string, unknown> }>>;
}

/** Moves an order's payment deadline into the past, as if 10 minutes had elapsed. */
export async function makeOverdue(ctx: TestContext, orderId: string): Promise<void> {
  await ctx.dataSource.query(`UPDATE orders SET expires_at = now() - interval '1 second' WHERE id = $1`, [orderId]);
}

/** Returns the supertest request (not a promise) so callers can chain `.expect(status)`. */
export function placeOrder(
  ctx: TestContext,
  body: { email: string; items: Array<{ productId: string; quantity: number }>; couponCode?: string },
  idempotencyKey?: string,
) {
  const req = ctx.http.post('/api/orders').send(body);
  return idempotencyKey ? req.set('Idempotency-Key', idempotencyKey) : req;
}

export function pay(ctx: TestContext, orderId: string, outcome: 'success' | 'failure', idempotencyKey?: string) {
  const req = ctx.http.post(`/api/orders/${orderId}/payments`).send({ outcome });
  return idempotencyKey ? req.set('Idempotency-Key', idempotencyKey) : req;
}
