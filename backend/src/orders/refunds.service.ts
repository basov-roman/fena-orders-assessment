import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Errors } from '../common/errors';
import { runSql } from '../database/sql';
import { OutboxService } from '../outbox/outbox.service';
import { orderStockLines, releaseStock } from '../products/stock';
import { Order } from './entities/order.entity';
import { Refund } from './entities/refund.entity';
import { RefundGateway } from './refund-gateway';

/**
 * Full refunds, in two steps:
 *  1. request (API): the order moves to refund_pending and a `refund.requested` event is committed;
 *  2. process (worker): calls the provider outside any DB transaction, then applies the result.
 * Provider calls are slow and may fail, so they are retried by the queue instead of blocking the request.
 */
@Injectable()
export class RefundsService {
  private readonly logger = new Logger(RefundsService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly gateway: RefundGateway,
  ) {}

  async request(orderId: string): Promise<Refund> {
    return this.dataSource.transaction(async (manager) => {
      const order = await manager.findOne(Order, { where: { id: orderId }, lock: { mode: 'pessimistic_write' } });
      if (!order) throw Errors.orderNotFound(orderId);
      if (order.paymentStatus !== 'paid') throw Errors.orderNotRefundable(order.paymentStatus);

      const refund = await manager.save(
        manager.create(Refund, {
          orderId: order.id,
          amountMinor: order.totalMinor,
          currency: order.currency,
          status: 'pending',
        }),
      );
      await manager.update(Order, { id: order.id }, { paymentStatus: 'refund_pending' });
      await this.outbox.record(manager, 'refund.requested', order.id, { orderId: order.id, refundId: refund.id });
      return refund;
    });
  }

  /** Worker step. Idempotent: a refund that is no longer pending is skipped. Throws to let the queue retry. */
  async process(refundId: string): Promise<'succeeded' | 'skipped'> {
    const refunds = this.dataSource.getRepository(Refund);
    const refund = await refunds.findOneBy({ id: refundId });
    if (!refund || refund.status !== 'pending') return 'skipped';

    await refunds.increment({ id: refund.id }, 'attempts', 1);
    let providerReference: string;
    try {
      ({ providerReference } = await this.gateway.refund({
        idempotencyKey: refund.id,
        orderId: refund.orderId,
        amountMinor: refund.amountMinor,
        currency: refund.currency,
      }));
    } catch (error) {
      await refunds.update({ id: refund.id }, { lastError: errorMessage(error) });
      throw error;
    }

    const applied = await this.dataSource.transaction(async (manager) => {
      await manager.findOne(Order, { where: { id: refund.orderId }, lock: { mode: 'pessimistic_write' } });
      const { affected } = await manager.update(
        Refund,
        { id: refund.id, status: 'pending' },
        { status: 'succeeded', providerReference, completedAt: new Date(), lastError: null },
      );
      if (!affected) return false;

      await manager.update(
        Order,
        { id: refund.orderId },
        { status: 'refunded', paymentStatus: 'refunded', refundedAt: new Date() },
      );
      // Assumption: with no fulfilment module, a full refund cancels the sale, so the goods go back to stock
      // and the order no longer counts as completed.
      await releaseStock(manager, await orderStockLines(manager, [refund.orderId]));
      await runSql(
        manager,
        `UPDATE customers c
            SET completed_orders_count = GREATEST(c.completed_orders_count - 1, 0), updated_at = now()
           FROM orders o
          WHERE o.id = $1 AND c.id = o.customer_id`,
        [refund.orderId],
      );
      await this.outbox.record(manager, 'order.refunded', refund.orderId, { orderId: refund.orderId });
      return true;
    });
    return applied ? 'succeeded' : 'skipped';
  }

  /** Called by the worker when all retries are used up: the order goes back to "paid" so a refund can be requested again. */
  async markFailed(refundId: string, reason: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const refund = await manager.findOneBy(Refund, { id: refundId });
      if (!refund) return;
      await manager.findOne(Order, { where: { id: refund.orderId }, lock: { mode: 'pessimistic_write' } });
      const { affected } = await manager.update(
        Refund,
        { id: refundId, status: 'pending' },
        { status: 'failed', lastError: reason },
      );
      if (affected) {
        await manager.update(
          Order,
          { id: refund.orderId, paymentStatus: 'refund_pending' },
          { paymentStatus: 'paid' },
        );
        this.logger.error(`Refund ${refundId} for order ${refund.orderId} failed permanently: ${reason}`);
      }
    });
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
