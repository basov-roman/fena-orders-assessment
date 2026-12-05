import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { runSql } from '../database/sql';
import { orderStockLines, releaseStock } from '../products/stock';

/**
 * Expires unpaid orders whose 10-minute payment window has passed.
 *
 * Runs in the worker on a timer, so it does not depend on the customer's browser or on API traffic.
 * Safe with many worker instances and after restarts:
 *  - FOR UPDATE SKIP LOCKED: instances split the work instead of blocking each other;
 *  - the UPDATE re-checks the status, so an order paid a moment earlier is never expired;
 *  - state lives only in the database, so a crashed sweep is simply picked up by the next one.
 */
@Injectable()
export class OrderExpirationService {
  constructor(private readonly dataSource: DataSource) {}

  /** Expires up to `limit` overdue orders. Returns the ids that were expired. */
  async expireOverdue(limit: number): Promise<string[]> {
    return this.dataSource.transaction(async (manager) => {
      const { rows } = await runSql<{ id: string }>(
        manager,
        `SELECT id FROM orders
          WHERE payment_status IN ('pending', 'failed') AND expires_at <= now()
          ORDER BY expires_at
          LIMIT $1
          FOR UPDATE SKIP LOCKED`,
        [limit],
      );
      if (rows.length === 0) return [];
      return this.expireOrders(
        manager,
        rows.map((r) => r.id),
      );
    });
  }

  /**
   * Expires the given orders if they are still unpaid: releases reserved stock and coupons and
   * increments the customers' abandonedOrdersCount. Call inside a transaction.
   */
  async expireOrders(manager: EntityManager, orderIds: string[]): Promise<string[]> {
    const { rows: expired } = await runSql<{ id: string; customer_id: string }>(
      manager,
      `UPDATE orders
          SET status = 'cancelled', payment_status = 'expired', expired_at = now(), updated_at = now()
        WHERE id = ANY($1::uuid[]) AND payment_status IN ('pending', 'failed')
        RETURNING id, customer_id`,
      [orderIds],
    );
    if (expired.length === 0) return [];
    const ids = expired.map((r) => r.id);

    await releaseStock(manager, await orderStockLines(manager, ids));

    await runSql(
      manager,
      `UPDATE discount_coupons
          SET reserved_by_order_id = NULL, updated_at = now()
        WHERE reserved_by_order_id = ANY($1::uuid[]) AND used_at IS NULL`,
      [ids],
    );

    await runSql(
      manager,
      `UPDATE customers c
          SET abandoned_orders_count = c.abandoned_orders_count + x.n, updated_at = now()
         FROM (SELECT customer_id, COUNT(*)::int AS n FROM orders WHERE id = ANY($1::uuid[]) GROUP BY customer_id) x
        WHERE c.id = x.customer_id`,
      [ids],
    );

    return ids;
  }
}
