import { OrderExpirationService } from '../src/orders/order-expiration.service';
import {
  couponState,
  createTestApp,
  customerCounters,
  makeOverdue,
  outboxEvents,
  pay,
  placeOrder,
  resetData,
  stockOf,
  TestContext,
} from './test-app';

describe('Payments and expiry', () => {
  let ctx: TestContext;
  let expiration: OrderExpirationService;

  beforeAll(async () => {
    ctx = await createTestApp();
    expiration = ctx.app.get(OrderExpirationService);
  });
  afterAll(() => ctx.app.close());
  beforeEach(() => resetData(ctx));

  const newOrder = async (couponCode?: string) =>
    (
      await placeOrder(ctx, {
        email: 'alice@example.com',
        items: [{ productId: 'prod_oak_desk', quantity: 1 }],
        ...(couponCode ? { couponCode } : {}),
      }).expect(201)
    ).body as { id: string; totals: { totalMinor: number } };

  describe('simulated payments', () => {
    it('keeps the order payable after a failed attempt, then confirms it on success', async () => {
      const order = await newOrder('WELCOME10');

      const failed = await pay(ctx, order.id, 'failure').expect(201);
      expect(failed.body.attempt.outcome).toBe('failed');
      expect(failed.body.order).toMatchObject({ status: 'pending_payment', paymentStatus: 'failed', availableActions: ['pay'] });

      const paid = await pay(ctx, order.id, 'success').expect(201);
      expect(paid.body.attempt).toMatchObject({ outcome: 'succeeded', amountMinor: order.totals.totalMinor });
      expect(paid.body.order).toMatchObject({ status: 'confirmed', paymentStatus: 'paid', availableActions: ['refund'] });
      expect(paid.body.order.paymentAttempts).toHaveLength(2);

      expect((await couponState(ctx, 'cus_alice', 'WELCOME10')).used_at).not.toBeNull();
      expect(await customerCounters(ctx, 'cus_alice')).toEqual({ completed: 4, abandoned: 1 });
    });

    it('commits an order.paid outbox event with the payment instead of sending the email inline', async () => {
      const order = await newOrder();
      await pay(ctx, order.id, 'success').expect(201);

      expect(await outboxEvents(ctx, order.id)).toEqual([{ type: 'order.paid', payload: { orderId: order.id } }]);
      expect(ctx.email.sent).toHaveLength(0); // the worker sends it, not the API request
    });

    it('rejects paying an order twice', async () => {
      const order = await newOrder();
      await pay(ctx, order.id, 'success').expect(201);
      const second = await pay(ctx, order.id, 'success').expect(409);
      expect(second.body.code).toBe('ORDER_NOT_PAYABLE');
    });

    it('replays a retried payment request with the same Idempotency-Key', async () => {
      const order = await newOrder();
      const first = await pay(ctx, order.id, 'success', 'pay-1').expect(201);
      const retry = await pay(ctx, order.id, 'success', 'pay-1').expect(201);

      expect(retry.body.attempt.id).toBe(first.body.attempt.id);
      expect(retry.body.order.paymentAttempts).toHaveLength(1);
    });

    it('records exactly one successful payment when several arrive at once', async () => {
      const order = await newOrder();
      const results = await Promise.all([1, 2, 3, 4].map((i) => pay(ctx, order.id, 'success', `concurrent-${i}`)));

      expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409]);
      const [{ count }] = await ctx.dataSource.query(
        `SELECT count(*)::int AS count FROM payment_attempts WHERE order_id = $1 AND outcome = 'succeeded'`,
        [order.id],
      );
      expect(count).toBe(1);
      expect(await customerCounters(ctx, 'cus_alice')).toEqual({ completed: 4, abandoned: 1 });
    });

    it('refuses payment once the 10-minute window has passed, expiring the order on the spot', async () => {
      const order = await newOrder();
      await makeOverdue(ctx, order.id);

      const res = await pay(ctx, order.id, 'success').expect(409);
      expect(res.body.code).toBe('PAYMENT_WINDOW_EXPIRED');

      const details = await ctx.http.get(`/api/orders/${order.id}`).expect(200);
      expect(details.body).toMatchObject({ status: 'cancelled', paymentStatus: 'expired', availableActions: [] });
      expect(await stockOf(ctx, 'prod_oak_desk')).toBe(12);
    });
  });

  describe('automatic expiry (worker sweep)', () => {
    it('expires only overdue unpaid orders and releases their stock and coupon', async () => {
      const overdueUnpaid = await newOrder('WELCOME10');
      const overdueFailed = await newOrder();
      await pay(ctx, overdueFailed.id, 'failure').expect(201);
      const paid = await newOrder();
      await pay(ctx, paid.id, 'success').expect(201);
      const stillOpen = await newOrder();
      await Promise.all([overdueUnpaid, overdueFailed, paid].map((o) => makeOverdue(ctx, o.id)));
      expect(await stockOf(ctx, 'prod_oak_desk')).toBe(8);

      const expired = await expiration.expireOverdue(100);

      expect(expired.sort()).toEqual([overdueUnpaid.id, overdueFailed.id].sort());
      const statuses = await ctx.dataSource.query(`SELECT id, payment_status FROM orders`);
      const byId = Object.fromEntries(statuses.map((r: any) => [r.id, r.payment_status]));
      expect(byId).toEqual({
        [overdueUnpaid.id]: 'expired',
        [overdueFailed.id]: 'expired',
        [paid.id]: 'paid',
        [stillOpen.id]: 'pending',
      });
      expect(await stockOf(ctx, 'prod_oak_desk')).toBe(10); // two reservations released
      expect((await couponState(ctx, 'cus_alice', 'WELCOME10')).reserved_by_order_id).toBeNull();
      expect(await customerCounters(ctx, 'cus_alice')).toEqual({ completed: 4, abandoned: 3 });

      // Idempotent: a second sweep (or a second worker instance) changes nothing.
      expect(await expiration.expireOverdue(100)).toEqual([]);
      expect(await stockOf(ctx, 'prod_oak_desk')).toBe(10);
    });

    it('lets a released coupon be used again', async () => {
      const first = await newOrder('WELCOME10');
      await makeOverdue(ctx, first.id);
      await expiration.expireOverdue(100);

      await placeOrder(ctx, {
        email: 'alice@example.com',
        items: [{ productId: 'prod_notebook', quantity: 1 }],
        couponCode: 'WELCOME10',
      }).expect(201);
    });

    it('expires an overdue order exactly once when a late payment races the sweep', async () => {
      const order = await newOrder();
      await makeOverdue(ctx, order.id);
      // Whichever takes the row lock first expires the order; the other sees it is no longer payable.
      const [payment, swept] = await Promise.all([pay(ctx, order.id, 'success'), expiration.expireOverdue(100)]);

      const [row] = await ctx.dataSource.query(`SELECT payment_status FROM orders WHERE id = $1`, [order.id]);
      expect(row.payment_status).toBe('expired');
      expect(payment.status).toBe(409);
      expect(swept.length).toBeLessThanOrEqual(1);
      expect(await stockOf(ctx, 'prod_oak_desk')).toBe(12); // released exactly once
    });
  });
});
