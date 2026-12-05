import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Hand-written so that the business invariants live in the database too, not only in code:
 *  - stock can only go negative for products that allow back-orders;
 *  - an order can have at most one successful payment and one active (pending/succeeded) refund;
 *  - one notification per (order, type) => idempotent email sending;
 *  - partial indexes serve the background jobs (overdue unpaid orders, unpublished outbox events).
 */
export class InitialSchema1796428800000 implements MigrationInterface {
  name = 'InitialSchema1796428800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // ---- Existing modules (customers & products), extended where the Orders module needs it ----
    await queryRunner.query(`
      CREATE TABLE customers (
        id                      varchar(64)  PRIMARY KEY,
        name                    varchar(200) NOT NULL,
        email                   varchar(320) NOT NULL,
        delivery_country        varchar(2)   NOT NULL,
        order_currency          varchar(3)   NOT NULL,
        completed_orders_count  integer      NOT NULL DEFAULT 0 CHECK (completed_orders_count >= 0),
        abandoned_orders_count  integer      NOT NULL DEFAULT 0 CHECK (abandoned_orders_count >= 0),
        created_at              timestamptz  NOT NULL DEFAULT now(),
        updated_at              timestamptz  NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(`CREATE UNIQUE INDEX customers_email_uq ON customers (lower(email))`);

    await queryRunner.query(`
      CREATE TABLE discount_coupons (
        id                    uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        customer_id           varchar(64)  NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
        code                  varchar(64)  NOT NULL,
        expired               boolean      NOT NULL DEFAULT false,
        discount_percentage   numeric(5,2) NOT NULL CHECK (discount_percentage > 0 AND discount_percentage <= 100),
        category              varchar(32)  NULL,
        reserved_by_order_id  uuid         NULL,
        used_at               timestamptz  NULL,
        created_at            timestamptz  NOT NULL DEFAULT now(),
        updated_at            timestamptz  NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX discount_coupons_customer_code_uq ON discount_coupons (customer_id, upper(code))`,
    );

    await queryRunner.query(`
      CREATE TABLE products (
        id                               varchar(64)  PRIMARY KEY,
        name                             varchar(200) NOT NULL,
        short_description                text         NOT NULL DEFAULT '',
        in_stock                         integer      NOT NULL,
        allow_selling_when_out_of_stock  boolean      NOT NULL DEFAULT false,
        category                         varchar(32)  NULL,
        price_gbp_minor                  integer      NULL CHECK (price_gbp_minor >= 0),
        price_eur_minor                  integer      NULL CHECK (price_eur_minor >= 0),
        created_at                       timestamptz  NOT NULL DEFAULT now(),
        updated_at                       timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT products_no_overselling CHECK (in_stock >= 0 OR allow_selling_when_out_of_stock)
      )`);

    // ---- Orders module ----
    await queryRunner.query(`
      CREATE TABLE orders (
        id                          uuid         PRIMARY KEY,
        reference                   varchar(16)  NOT NULL UNIQUE,
        customer_id                 varchar(64)  NOT NULL REFERENCES customers(id),
        customer_email              varchar(320) NOT NULL,
        customer_name               varchar(200) NOT NULL,
        delivery_country            varchar(2)   NOT NULL,
        currency                    varchar(3)   NOT NULL,
        status                      varchar(32)  NOT NULL
          CHECK (status IN ('pending_payment', 'confirmed', 'cancelled', 'refunded')),
        payment_status              varchar(32)  NOT NULL
          CHECK (payment_status IN ('pending', 'failed', 'paid', 'expired', 'refund_pending', 'refunded')),
        coupon_id                   uuid         NULL REFERENCES discount_coupons(id) ON DELETE SET NULL,
        coupon_code                 varchar(64)  NULL,
        coupon_discount_percentage  numeric(5,2) NULL,
        coupon_category             varchar(32)  NULL,
        vat_rate_bps                integer      NOT NULL CHECK (vat_rate_bps >= 0),
        subtotal_minor              integer      NOT NULL CHECK (subtotal_minor >= 0),
        discount_minor              integer      NOT NULL CHECK (discount_minor >= 0),
        net_minor                   integer      NOT NULL CHECK (net_minor >= 0),
        vat_minor                   integer      NOT NULL CHECK (vat_minor >= 0),
        total_minor                 integer      NOT NULL CHECK (total_minor >= 0),
        idempotency_key             varchar(128) NULL UNIQUE,
        expires_at                  timestamptz  NOT NULL,
        paid_at                     timestamptz  NULL,
        expired_at                  timestamptz  NULL,
        refunded_at                 timestamptz  NULL,
        created_at                  timestamptz  NOT NULL DEFAULT now(),
        updated_at                  timestamptz  NOT NULL DEFAULT now()
      )`);
    // Serves the expiration sweep: only unpaid orders are indexed, so the index stays small.
    await queryRunner.query(
      `CREATE INDEX orders_awaiting_payment_idx ON orders (expires_at) WHERE payment_status IN ('pending', 'failed')`,
    );
    await queryRunner.query(`CREATE INDEX orders_customer_email_created_idx ON orders (customer_email, created_at DESC)`);
    await queryRunner.query(`CREATE INDEX orders_created_idx ON orders (created_at DESC)`);

    await queryRunner.query(`
      ALTER TABLE discount_coupons
        ADD CONSTRAINT discount_coupons_reserved_by_order_fk
        FOREIGN KEY (reserved_by_order_id) REFERENCES orders(id) ON DELETE SET NULL`);

    await queryRunner.query(`
      CREATE TABLE order_items (
        id                uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id          uuid         NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        product_id        varchar(64)  NOT NULL REFERENCES products(id),
        product_name      varchar(200) NOT NULL,
        product_category  varchar(32)  NULL,
        unit_price_minor  integer      NOT NULL CHECK (unit_price_minor >= 0),
        quantity          integer      NOT NULL CHECK (quantity > 0),
        subtotal_minor    integer      NOT NULL CHECK (subtotal_minor >= 0),
        discount_minor    integer      NOT NULL CHECK (discount_minor >= 0),
        net_minor         integer      NOT NULL CHECK (net_minor >= 0),
        CONSTRAINT order_items_order_product_uq UNIQUE (order_id, product_id)
      )`);

    await queryRunner.query(`
      CREATE TABLE payment_attempts (
        id               uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id         uuid         NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        outcome          varchar(16)  NOT NULL CHECK (outcome IN ('succeeded', 'failed')),
        failure_reason   varchar(255) NULL,
        amount_minor     integer      NOT NULL,
        currency         varchar(3)   NOT NULL,
        idempotency_key  varchar(128) NULL,
        created_at       timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT payment_attempts_idempotency_uq UNIQUE (order_id, idempotency_key)
      )`);
    // Last line of defence against double charging.
    await queryRunner.query(
      `CREATE UNIQUE INDEX payment_attempts_one_success_uq ON payment_attempts (order_id) WHERE outcome = 'succeeded'`,
    );

    await queryRunner.query(`
      CREATE TABLE refunds (
        id                  uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id            uuid         NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        amount_minor        integer      NOT NULL CHECK (amount_minor >= 0),
        currency            varchar(3)   NOT NULL,
        status              varchar(16)  NOT NULL CHECK (status IN ('pending', 'succeeded', 'failed')),
        attempts            integer      NOT NULL DEFAULT 0,
        last_error          text         NULL,
        provider_reference  varchar(64)  NULL,
        completed_at        timestamptz  NULL,
        created_at          timestamptz  NOT NULL DEFAULT now(),
        updated_at          timestamptz  NOT NULL DEFAULT now()
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX refunds_one_active_uq ON refunds (order_id) WHERE status IN ('pending', 'succeeded')`,
    );

    await queryRunner.query(`
      CREATE TABLE notifications (
        id          uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        order_id    uuid         NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
        type        varchar(32)  NOT NULL CHECK (type IN ('order_confirmation', 'refund_confirmation')),
        channel     varchar(16)  NOT NULL DEFAULT 'email',
        recipient   varchar(320) NOT NULL,
        status      varchar(16)  NOT NULL CHECK (status IN ('pending', 'sent', 'failed')),
        attempts    integer      NOT NULL DEFAULT 0,
        last_error  text         NULL,
        sent_at     timestamptz  NULL,
        created_at  timestamptz  NOT NULL DEFAULT now(),
        updated_at  timestamptz  NOT NULL DEFAULT now(),
        CONSTRAINT notifications_order_type_uq UNIQUE (order_id, type)
      )`);

    await queryRunner.query(`
      CREATE TABLE outbox_events (
        id                uuid         PRIMARY KEY DEFAULT gen_random_uuid(),
        type              varchar(64)  NOT NULL,
        aggregate_id      uuid         NOT NULL,
        payload           jsonb        NOT NULL,
        created_at        timestamptz  NOT NULL DEFAULT now(),
        published_at      timestamptz  NULL,
        publish_attempts  integer      NOT NULL DEFAULT 0,
        last_error        text         NULL
      )`);
    await queryRunner.query(
      `CREATE INDEX outbox_events_unpublished_idx ON outbox_events (created_at) WHERE published_at IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS outbox_events`);
    await queryRunner.query(`DROP TABLE IF EXISTS notifications`);
    await queryRunner.query(`DROP TABLE IF EXISTS refunds`);
    await queryRunner.query(`DROP TABLE IF EXISTS payment_attempts`);
    await queryRunner.query(`DROP TABLE IF EXISTS order_items`);
    await queryRunner.query(
      `ALTER TABLE discount_coupons DROP CONSTRAINT IF EXISTS discount_coupons_reserved_by_order_fk`,
    );
    await queryRunner.query(`DROP TABLE IF EXISTS orders`);
    await queryRunner.query(`DROP TABLE IF EXISTS products`);
    await queryRunner.query(`DROP TABLE IF EXISTS discount_coupons`);
    await queryRunner.query(`DROP TABLE IF EXISTS customers`);
  }
}
