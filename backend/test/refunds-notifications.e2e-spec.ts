import type { Queue } from 'bullmq';
import { APP_CONFIG, AppConfig } from '../src/config/app-config';
import { NotificationsService } from '../src/notifications/notifications.service';
import { RefundsService } from '../src/orders/refunds.service';
import { OutboxRelayService } from '../src/worker/outbox-relay.service';
import {
  createTestApp,
  customerCounters,
  outboxEvents,
  pay,
  placeOrder,
  resetData,
  stockOf,
  TestContext,
} from './test-app';

describe('Refunds, confirmation emails and the outbox', () => {
  let ctx: TestContext;
  let refunds: RefundsService;
  let notifications: NotificationsService;

  beforeAll(async () => {
    ctx = await createTestApp();
    refunds = ctx.app.get(RefundsService);
    notifications = ctx.app.get(NotificationsService);
  });
  afterAll(() => ctx.app.close());
  beforeEach(() => resetData(ctx));

  const paidOrder = async () => {
    const order = (
      await placeOrder(ctx, { email: 'alice@example.com', items: [{ productId: 'prod_oak_desk', quantity: 2 }] }).expect(201)
    ).body;
    await pay(ctx, order.id, 'success').expect(201);
    return order as { id: string; reference: string; totals: { totalMinor: number } };
  };

  const latestRefundId = async (orderId: string): Promise<string> =>
    (await ctx.dataSource.query(`SELECT id FROM refunds WHERE order_id = $1 ORDER BY created_at DESC LIMIT 1`, [orderId]))[0]
      .id;

  describe('refunds', () => {
    it('only refunds paid orders', async () => {
      const unpaid = (
        await placeOrder(ctx, { email: 'alice@example.com', items: [{ productId: 'prod_notebook', quantity: 1 }] }).expect(201)
      ).body;
      const res = await ctx.http.post(`/api/orders/${unpaid.id}/refund`).expect(409);
      expect(res.body.code).toBe('ORDER_NOT_REFUNDABLE');
    });

    it('accepts the request immediately and completes it in the background', async () => {
      const order = await paidOrder();
      expect(await stockOf(ctx, 'prod_oak_desk')).toBe(10);

      const accepted = await ctx.http.post(`/api/orders/${order.id}/refund`).expect(202);
      expect(accepted.body).toMatchObject({ status: 'confirmed', paymentStatus: 'refund_pending', availableActions: [] });
      await ctx.http.post(`/api/orders/${order.id}/refund`).expect(409); // no second refund while one is pending
      const refundId = await latestRefundId(order.id);
      expect((await outboxEvents(ctx, order.id)).map((e) => e.type)).toEqual(['order.paid', 'refund.requested']);

      // Worker step
      expect(await refunds.process(refundId)).toBe('succeeded');

      const details = (await ctx.http.get(`/api/orders/${order.id}`).expect(200)).body;
      expect(details).toMatchObject({ status: 'refunded', paymentStatus: 'refunded' });
      expect(details.refunds[0]).toMatchObject({ status: 'succeeded', amountMinor: order.totals.totalMinor });
      expect(ctx.refundGateway.calls).toEqual([expect.objectContaining({ idempotencyKey: refundId, amountMinor: order.totals.totalMinor })]);
      expect(await stockOf(ctx, 'prod_oak_desk')).toBe(12);
      expect(await customerCounters(ctx, 'cus_alice')).toEqual({ completed: 3, abandoned: 1 });
      expect((await outboxEvents(ctx, order.id)).map((e) => e.type)).toEqual(['order.paid', 'refund.requested', 'order.refunded']);

      // A duplicated queue message is harmless.
      expect(await refunds.process(refundId)).toBe('skipped');
      expect(ctx.refundGateway.calls).toHaveLength(1);
    });

    it('keeps the refund pending while the provider fails, and returns the order to "paid" if it never succeeds', async () => {
      const order = await paidOrder();
      await ctx.http.post(`/api/orders/${order.id}/refund`).expect(202);
      const refundId = await latestRefundId(order.id);

      ctx.refundGateway.failNext = 1;
      await expect(refunds.process(refundId)).rejects.toThrow('Refund provider unavailable');
      let details = (await ctx.http.get(`/api/orders/${order.id}`)).body;
      expect(details.paymentStatus).toBe('refund_pending');
      expect(details.refunds[0]).toMatchObject({ status: 'pending', attempts: 1, lastError: 'Refund provider unavailable (test)' });

      // The queue gave up after its last retry:
      await refunds.markFailed(refundId, 'Refund provider unavailable (test)');
      details = (await ctx.http.get(`/api/orders/${order.id}`)).body;
      expect(details).toMatchObject({ paymentStatus: 'paid', availableActions: ['refund'] });
      expect(details.refunds[0].status).toBe('failed');

      // ...so the customer can ask again.
      await ctx.http.post(`/api/orders/${order.id}/refund`).expect(202);
    });
  });

  describe('confirmation email', () => {
    it('sends the order confirmation with the order details, once', async () => {
      const order = await paidOrder();

      expect(await notifications.send('order_confirmation', order.id)).toBe('sent');
      expect(await notifications.send('order_confirmation', order.id)).toBe('skipped'); // duplicate message

      expect(ctx.email.sent).toHaveLength(1);
      const [email] = ctx.email.sent;
      expect(email.to).toBe('alice@example.com');
      expect(email.subject).toBe(`Order confirmation ${order.reference}`);
      expect(email.text).toContain('2 × Oak Writing Desk');
      expect(email.text).toContain('VAT 20% (GB)');
    });

    it('does not affect the paid order when sending fails, and succeeds on a retry', async () => {
      const order = await paidOrder();

      ctx.email.failNext = 2;
      await expect(notifications.send('order_confirmation', order.id)).rejects.toThrow('SMTP server unavailable');
      await expect(notifications.send('order_confirmation', order.id)).rejects.toThrow('SMTP server unavailable');

      let details = (await ctx.http.get(`/api/orders/${order.id}`)).body;
      expect(details.paymentStatus).toBe('paid');
      expect(details.notifications[0]).toMatchObject({ status: 'pending', attempts: 2, lastError: 'SMTP server unavailable (test)' });

      expect(await notifications.send('order_confirmation', order.id)).toBe('sent');
      details = (await ctx.http.get(`/api/orders/${order.id}`)).body;
      expect(details.notifications[0]).toMatchObject({ status: 'sent', attempts: 3, lastError: null });
    });

    it('keeps a permanently failed email visible and lets it be re-sent', async () => {
      const order = await paidOrder();
      ctx.email.failNext = 1;
      await expect(notifications.send('order_confirmation', order.id)).rejects.toThrow();
      await notifications.markFailed('order_confirmation', order.id, 'gave up after 6 attempts');

      await ctx.http.post(`/api/orders/${order.id}/notifications/order_confirmation/retry`).expect(202);

      const details = (await ctx.http.get(`/api/orders/${order.id}`)).body;
      expect(details.notifications[0].status).toBe('pending');
      expect((await outboxEvents(ctx, order.id)).at(-1)).toEqual({
        type: 'notification.retry_requested',
        payload: { orderId: order.id, notificationType: 'order_confirmation' },
      });
      // Re-sending something that is not failed is refused.
      await ctx.http.post(`/api/orders/${order.id}/notifications/order_confirmation/retry`).expect(409);
    });
  });

  describe('outbox relay', () => {
    const fakeQueue = () => {
      const jobs: Array<{ name: string; data: unknown; jobId?: string }> = [];
      const queue = {
        jobs,
        fail: false,
        add: jest.fn(async (name: string, data: unknown, opts?: { jobId?: string }) => {
          if (queue.fail) throw new Error('Redis down (test)');
          jobs.push({ name, data, jobId: opts?.jobId });
        }),
      };
      return queue;
    };

    it('publishes committed events to the right queues, de-duplicated by event id', async () => {
      const notificationsQueue = fakeQueue();
      const refundsQueue = fakeQueue();
      const relay = new OutboxRelayService(
        ctx.dataSource,
        notificationsQueue as unknown as Queue,
        refundsQueue as unknown as Queue,
        ctx.app.get<AppConfig>(APP_CONFIG),
      );
      const order = await paidOrder();
      await ctx.http.post(`/api/orders/${order.id}/refund`).expect(202);

      expect(await relay.relayBatch()).toBe(2);
      expect(notificationsQueue.jobs).toEqual([{ name: 'order.paid', data: { orderId: order.id }, jobId: expect.any(String) }]);
      expect(refundsQueue.jobs).toEqual([
        { name: 'refund.requested', data: { orderId: order.id, refundId: expect.any(String) }, jobId: expect.any(String) },
      ]);
      expect(await relay.relayBatch()).toBe(0); // marked as published
    });

    it('keeps events in Postgres when the queue is unavailable, and publishes them later', async () => {
      const notificationsQueue = fakeQueue();
      const relay = new OutboxRelayService(
        ctx.dataSource,
        notificationsQueue as unknown as Queue,
        fakeQueue() as unknown as Queue,
        ctx.app.get<AppConfig>(APP_CONFIG),
      );
      await paidOrder();

      notificationsQueue.fail = true;
      await expect(relay.relayBatch()).rejects.toThrow('Redis down');
      const [{ count }] = await ctx.dataSource.query(`SELECT count(*)::int AS count FROM outbox_events WHERE published_at IS NULL`);
      expect(count).toBe(1);

      notificationsQueue.fail = false;
      expect(await relay.relayBatch()).toBe(1);
      expect(notificationsQueue.jobs).toHaveLength(1);
    });
  });
});
