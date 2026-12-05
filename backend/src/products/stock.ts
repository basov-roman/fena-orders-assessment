import { EntityManager } from 'typeorm';
import { Errors } from '../common/errors';
import { runSql } from '../database/sql';

export interface StockLine {
  productId: string;
  quantity: number;
}

/** Same lock order everywhere (sorted product ids) so concurrent transactions cannot deadlock on stock rows. */
function sorted(lines: StockLine[]): StockLine[] {
  return [...lines].sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
}

/**
 * Atomically takes stock for an order. The conditional UPDATE is the concurrency control:
 * two customers racing for the last item are serialised by the row lock, and the second one
 * re-checks `in_stock >= qty` against the committed value and gets 0 rows => INSUFFICIENT_STOCK.
 * (A CHECK constraint on the table is the final safety net.)
 */
export async function reserveStock(manager: EntityManager, lines: StockLine[]): Promise<void> {
  for (const line of sorted(lines)) {
    const { affected } = await runSql(
      manager,
      `UPDATE products
          SET in_stock = in_stock - $2, updated_at = now()
        WHERE id = $1 AND (allow_selling_when_out_of_stock OR in_stock >= $2)`,
      [line.productId, line.quantity],
    );
    if (affected === 0) {
      const { rows } = await runSql<{ name: string; in_stock: number }>(
        manager,
        `SELECT name, in_stock FROM products WHERE id = $1`,
        [line.productId],
      );
      throw Errors.insufficientStock(line.productId, rows[0]?.name ?? line.productId, rows[0]?.in_stock ?? 0);
    }
  }
}

/** Puts stock back (order expired or refunded). */
export async function releaseStock(manager: EntityManager, lines: StockLine[]): Promise<void> {
  for (const line of sorted(lines)) {
    await runSql(manager, `UPDATE products SET in_stock = in_stock + $2, updated_at = now() WHERE id = $1`, [
      line.productId,
      line.quantity,
    ]);
  }
}

export async function orderStockLines(manager: EntityManager, orderIds: string[]): Promise<StockLine[]> {
  const { rows } = await runSql<{ product_id: string; quantity: number }>(
    manager,
    `SELECT product_id, SUM(quantity)::int AS quantity
       FROM order_items
      WHERE order_id = ANY($1::uuid[])
      GROUP BY product_id`,
    [orderIds],
  );
  return rows.map((r) => ({ productId: r.product_id, quantity: r.quantity }));
}
