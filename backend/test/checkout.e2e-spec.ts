import { couponState, createTestApp, placeOrder, resetData, stockOf, TestContext } from './test-app';

describe('Checkout (quote + place order)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(() => ctx.app.close());
  beforeEach(() => resetData(ctx));

  describe('pricing review', () => {
    it('prices a UK order in GBP with 20% VAT and a furniture-only coupon', async () => {
      const res = await ctx.http
        .post('/api/orders/quote')
        .send({
          email: '  Alice@Example.com ', // e-mail matching is case-insensitive
          items: [
            { productId: 'prod_oak_desk', quantity: 1 },
            { productId: 'prod_notebook', quantity: 3 },
          ],
          couponCode: 'furniture20',
        })
        .expect(200);

      expect(res.body.currency).toBe('GBP');
      expect(res.body.customer).toEqual({ name: 'Alice Johnson', email: 'alice@example.com', deliveryCountry: 'GB' });
      expect(res.body.items.map((i: any) => [i.productId, i.discountMinor])).toEqual([
        ['prod_oak_desk', 5000],
        ['prod_notebook', 0], // no category -> furniture coupon does not apply
      ]);
      expect(res.body.totals).toEqual({
        subtotalMinor: 28749,
        discountMinor: 5000,
        netMinor: 23749,
        vatRateBps: 2000,
        vatMinor: 4750,
        totalMinor: 28499,
      });
    });

    it('prices an Irish order in EUR with 23% VAT', async () => {
      const res = await ctx.http
        .post('/api/orders/quote')
        .send({ email: 'liam@example.com', items: [{ productId: 'prod_headphones', quantity: 2 }] })
        .expect(200);

      expect(res.body.currency).toBe('EUR');
      expect(res.body.totals).toMatchObject({ subtotalMinor: 45800, vatRateBps: 2300, vatMinor: 10534, totalMinor: 56334 });
    });

    it('uses the customer currency, not the delivery country (UK delivery paid in EUR)', async () => {
      const res = await ctx.http
        .post('/api/orders/quote')
        .send({ email: 'emma@example.com', items: [{ productId: 'prod_oak_desk', quantity: 1 }] })
        .expect(200);

      expect(res.body.currency).toBe('EUR');
      expect(res.body.totals).toMatchObject({ subtotalMinor: 28999, vatRateBps: 2000 });
    });
  });

  describe('validation', () => {
    const cases: Array<[string, Record<string, unknown>, number, string]> = [
      ['unknown customer', { email: 'nobody@example.com', items: [{ productId: 'prod_notebook', quantity: 1 }] }, 422, 'CUSTOMER_NOT_FOUND'],
      ['unknown product', { email: 'alice@example.com', items: [{ productId: 'nope', quantity: 1 }] }, 422, 'PRODUCT_NOT_FOUND'],
      ['product without a price in the customer currency', { email: 'liam@example.com', items: [{ productId: 'prod_webcam', quantity: 1 }] }, 422, 'PRODUCT_NOT_AVAILABLE_IN_CURRENCY'],
      ['product without any price', { email: 'alice@example.com', items: [{ productId: 'prod_smart_speaker', quantity: 1 }] }, 422, 'PRODUCT_NOT_AVAILABLE_IN_CURRENCY'],
      ['out of stock, back-orders not allowed', { email: 'alice@example.com', items: [{ productId: 'prod_keyboard', quantity: 1 }] }, 409, 'INSUFFICIENT_STOCK'],
      ['more than in stock', { email: 'alice@example.com', items: [{ productId: 'prod_monitor', quantity: 7 }] }, 409, 'INSUFFICIENT_STOCK'],
      ['expired coupon', { email: 'alice@example.com', items: [{ productId: 'prod_notebook', quantity: 1 }], couponCode: 'SUMMER15' }, 422, 'COUPON_EXPIRED'],
      ["another customer's coupon", { email: 'alice@example.com', items: [{ productId: 'prod_headphones', quantity: 1 }], couponCode: 'ELECTRO15' }, 422, 'COUPON_NOT_FOUND'],
      ['category coupon without matching products', { email: 'alice@example.com', items: [{ productId: 'prod_headphones', quantity: 1 }], couponCode: 'FURNITURE20' }, 422, 'COUPON_NOT_APPLICABLE'],
      ['duplicate lines over the per-product limit', { email: 'alice@example.com', items: [{ productId: 'prod_notebook', quantity: 60 }, { productId: 'prod_notebook', quantity: 60 }] }, 422, 'QUANTITY_LIMIT_EXCEEDED'],
    ];

    it.each(cases)('rejects %s', async (_name, body, status, code) => {
      const res = await ctx.http.post('/api/orders').send(body).expect(status);
      expect(res.body.code).toBe(code);
      const [{ count }] = await ctx.dataSource.query('SELECT count(*)::int AS count FROM orders');
      expect(count).toBe(0);
    });

    it.each([
      ['missing email', { items: [{ productId: 'prod_notebook', quantity: 1 }] }],
      ['empty cart', { email: 'alice@example.com', items: [] }],
      ['zero quantity', { email: 'alice@example.com', items: [{ productId: 'prod_notebook', quantity: 0 }] }],
      ['fractional quantity', { email: 'alice@example.com', items: [{ productId: 'prod_notebook', quantity: 1.5 }] }],
      ['unknown fields', { email: 'alice@example.com', items: [{ productId: 'prod_notebook', quantity: 1 }], totalMinor: 1 }],
    ])('returns 400 for a malformed request: %s', async (_name, body) => {
      await ctx.http.post('/api/orders').send(body).expect(400);
    });
  });

  describe('placing an order', () => {
    it('creates an unpaid order with a 10-minute payment window, reserving stock and the coupon', async () => {
      const res = await placeOrder(ctx, {
        email: 'alice@example.com',
        items: [{ productId: 'prod_oak_desk', quantity: 2 }],
        couponCode: 'FURNITURE20',
      }).expect(201);

      const order = res.body;
      expect(order.reference).toMatch(/^FO-[A-Z0-9]{8}$/);
      expect(order.status).toBe('pending_payment');
      expect(order.paymentStatus).toBe('pending');
      expect(order.availableActions).toEqual(['pay']);
      const windowMs = new Date(order.expiresAt).getTime() - new Date(order.createdAt).getTime();
      expect(Math.abs(windowMs - 600_000)).toBeLessThan(2_000);

      expect(await stockOf(ctx, 'prod_oak_desk')).toBe(10);
      expect((await couponState(ctx, 'cus_alice', 'FURNITURE20')).reserved_by_order_id).toBe(order.id);
    });

    it('does not let one coupon be used by two unpaid orders', async () => {
      const body = { email: 'alice@example.com', items: [{ productId: 'prod_oak_desk', quantity: 1 }], couponCode: 'WELCOME10' };
      await placeOrder(ctx, body).expect(201);
      const second = await placeOrder(ctx, body).expect(409);
      expect(second.body.code).toBe('COUPON_ALREADY_USED');
    });

    it('allows back-orders for products that permit selling when out of stock', async () => {
      await placeOrder(ctx, { email: 'alice@example.com', items: [{ productId: 'prod_sofa', quantity: 2 }] }).expect(201);
      expect(await stockOf(ctx, 'prod_sofa')).toBe(-2);
    });

    it('sells the last item exactly once when customers race for it', async () => {
      const emails = ['alice@example.com', 'liam@example.com', 'emma@example.com', 'sean@example.com', 'noah@example.com'];
      const results = await Promise.all(
        emails.map((email) => placeOrder(ctx, { email, items: [{ productId: 'prod_bookshelf', quantity: 1 }] })),
      );

      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409, 409, 409, 409]);
      expect(results.filter((r) => r.status === 409).every((r) => r.body.code === 'INSUFFICIENT_STOCK')).toBe(true);
      expect(await stockOf(ctx, 'prod_bookshelf')).toBe(0);
    });

    it('is idempotent: retrying with the same Idempotency-Key returns the same order', async () => {
      const body = { email: 'alice@example.com', items: [{ productId: 'prod_monitor', quantity: 1 }] };
      const first = await placeOrder(ctx, body, 'key-123').expect(201);
      const retry = await placeOrder(ctx, body, 'key-123').expect(200);

      expect(retry.body.id).toBe(first.body.id);
      expect(retry.headers['idempotent-replayed']).toBe('true');
      expect(await stockOf(ctx, 'prod_monitor')).toBe(5); // reserved once, not twice
    });

    it('is idempotent under concurrent duplicates (double click)', async () => {
      const body = { email: 'alice@example.com', items: [{ productId: 'prod_monitor', quantity: 1 }] };
      const results = await Promise.all([1, 2, 3].map(() => placeOrder(ctx, body, 'double-click')));

      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect(await stockOf(ctx, 'prod_monitor')).toBe(5);
    });

    it('rejects reusing an Idempotency-Key for another customer', async () => {
      await placeOrder(ctx, { email: 'alice@example.com', items: [{ productId: 'prod_notebook', quantity: 1 }] }, 'shared').expect(201);
      const res = await placeOrder(ctx, { email: 'liam@example.com', items: [{ productId: 'prod_notebook', quantity: 1 }] }, 'shared').expect(422);
      expect(res.body.code).toBe('IDEMPOTENCY_KEY_REUSED');
    });
  });

  describe('order management', () => {
    it('lists orders newest first, filtered by customer email and payment status', async () => {
      await placeOrder(ctx, { email: 'alice@example.com', items: [{ productId: 'prod_notebook', quantity: 2 }] }).expect(201);
      await placeOrder(ctx, { email: 'liam@example.com', items: [{ productId: 'prod_notebook', quantity: 1 }] }).expect(201);
      const latest = await placeOrder(ctx, { email: 'alice@example.com', items: [{ productId: 'prod_monitor', quantity: 1 }] }).expect(201);

      const res = await ctx.http.get('/api/orders').query({ email: 'ALICE@example.com', paymentStatus: 'pending' }).expect(200);
      expect(res.body.total).toBe(2);
      expect(res.body.items[0]).toMatchObject({ id: latest.body.id, itemCount: 1, customerEmail: 'alice@example.com' });
      expect(res.body.items[1].itemCount).toBe(2);
    });

    it('returns 404 for an unknown order and 400 for a malformed id', async () => {
      await ctx.http.get('/api/orders/7f1b0b1e-5d0a-4f43-9a51-7a1f2c3d4e5f').expect(404);
      await ctx.http.get('/api/orders/not-a-uuid').expect(400);
    });
  });
});
