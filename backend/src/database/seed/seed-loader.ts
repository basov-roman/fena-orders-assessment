import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DataSource } from 'typeorm';

/** Input formats exactly as in the brief (sections 6.1 and 6.2). */
export interface SeedCoupon {
  code: string;
  expired: boolean;
  discountPercentage: number;
  category: string | null;
}

export interface SeedCustomer {
  id: string;
  name: string;
  email: string;
  deliveryCountry: string;
  orderCurrency: string;
  completedOrdersCount: number;
  abandonedOrdersCount: number;
  discountCoupons: SeedCoupon[];
}

export interface SeedProduct {
  id: string;
  name: string;
  shortDescription: string;
  inStock: number;
  allowSellingWhenOutOfStock: boolean;
  category: string | null;
  priceList: { gbpMinor?: number; eurMinor?: number };
}

export const DEFAULT_SEED_DIR = resolve(__dirname, 'data');

export function readJson<T>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T;
}

export function loadDefaultSeed(): { customers: SeedCustomer[]; products: SeedProduct[] } {
  return {
    customers: readJson<SeedCustomer[]>(resolve(DEFAULT_SEED_DIR, 'customers.json')),
    products: readJson<SeedProduct[]>(resolve(DEFAULT_SEED_DIR, 'products.json')),
  };
}

/** Idempotent upsert of customers (with coupons) and products. `reset` wipes all orders and reference data first. */
export async function seed(
  ds: DataSource,
  customers: SeedCustomer[],
  products: SeedProduct[],
  reset: boolean,
): Promise<void> {
  await ds.transaction(async (manager) => {
    if (reset) {
      await manager.query(
        `TRUNCATE outbox_events, notifications, refunds, payment_attempts, order_items, orders, discount_coupons, customers, products`,
      );
    }

    for (const c of customers) {
      await manager.query(
        `INSERT INTO customers (id, name, email, delivery_country, order_currency, completed_orders_count, abandoned_orders_count)
         VALUES ($1, $2, lower($3), $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, email = EXCLUDED.email, delivery_country = EXCLUDED.delivery_country,
           order_currency = EXCLUDED.order_currency, completed_orders_count = EXCLUDED.completed_orders_count,
           abandoned_orders_count = EXCLUDED.abandoned_orders_count, updated_at = now()`,
        [c.id, c.name, c.email.trim(), c.deliveryCountry, c.orderCurrency, c.completedOrdersCount, c.abandonedOrdersCount],
      );
      for (const coupon of c.discountCoupons ?? []) {
        await manager.query(
          `INSERT INTO discount_coupons (customer_id, code, expired, discount_percentage, category)
           VALUES ($1, $2, $3, $4, $5)
           ON CONFLICT (customer_id, upper(code)) DO UPDATE SET
             expired = EXCLUDED.expired, discount_percentage = EXCLUDED.discount_percentage,
             category = EXCLUDED.category, updated_at = now()`,
          [c.id, coupon.code, coupon.expired, coupon.discountPercentage, coupon.category],
        );
      }
    }

    for (const p of products) {
      await manager.query(
        `INSERT INTO products (id, name, short_description, in_stock, allow_selling_when_out_of_stock, category, price_gbp_minor, price_eur_minor)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO UPDATE SET
           name = EXCLUDED.name, short_description = EXCLUDED.short_description, in_stock = EXCLUDED.in_stock,
           allow_selling_when_out_of_stock = EXCLUDED.allow_selling_when_out_of_stock, category = EXCLUDED.category,
           price_gbp_minor = EXCLUDED.price_gbp_minor, price_eur_minor = EXCLUDED.price_eur_minor, updated_at = now()`,
        [
          p.id,
          p.name,
          p.shortDescription ?? '',
          p.inStock,
          p.allowSellingWhenOutOfStock,
          p.category,
          p.priceList?.gbpMinor ?? null,
          p.priceList?.eurMinor ?? null,
        ],
      );
    }
  });
}
