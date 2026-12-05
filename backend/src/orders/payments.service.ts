import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Errors } from '../common/errors';
import { Customer, DiscountCoupon } from '../customers/customer.entity';
import { OutboxService } from '../outbox/outbox.service';
import { SimulatePaymentDto } from './dto/payment-request.dto';
import { Order } from './entities/order.entity';
import { PaymentAttempt } from './entities/payment-attempt.entity';
import { OrderExpirationService } from './order-expiration.service';
import { AWAITING_PAYMENT } from './order-status';

const DEFAULT_FAILURE_REASON = 'Card declined (simulated)';

type AttemptOutcome =
  | { kind: 'recorded'; attempt: PaymentAttempt }
  | { kind: 'replayed'; attempt: PaymentAttempt }
  | { kind: 'expired' };

/**
 * Records simulated payment attempts.
 *
 * In production the result would arrive from the payment provider (redirect + webhook) and be applied by
 * this same transaction, keyed by the provider's payment id instead of the client's Idempotency-Key.
 * The confirmation email is NOT sent here: an `order.paid` outbox event is committed with the payment
 * and handled by the worker, so email problems can neither slow down nor undo a successful payment.
 */
@Injectable()
export class PaymentsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly outbox: OutboxService,
    private readonly expiration: OrderExpirationService,
  ) {}

  async attempt(orderId: string, request: SimulatePaymentDto, idempotencyKey?: string): Promise<PaymentAttempt> {
    const result = await this.dataSource.transaction(async (manager): Promise<AttemptOutcome> => {
      // Row lock serialises concurrent payment attempts and the expiry sweep for this order.
      const order = await manager.findOne(Order, { where: { id: orderId }, lock: { mode: 'pessimistic_write' } });
      if (!order) throw Errors.orderNotFound(orderId);

      if (idempotencyKey) {
        const previous = await manager.findOneBy(PaymentAttempt, { orderId, idempotencyKey });
        if (previous) return { kind: 'replayed', attempt: previous };
      }

      if (!AWAITING_PAYMENT.includes(order.paymentStatus)) throw Errors.orderNotPayable(order.paymentStatus);

      if (order.expiresAt.getTime() <= Date.now()) {
        // The sweep has not reached this order yet: expire it now and commit, then report it.
        await this.expiration.expireOrders(manager, [order.id]);
        return { kind: 'expired' };
      }

      const succeeded = request.outcome === 'success';
      const attempt = await manager.save(
        manager.create(PaymentAttempt, {
          orderId: order.id,
          outcome: succeeded ? 'succeeded' : 'failed',
          failureReason: succeeded ? null : request.failureReason?.trim() || DEFAULT_FAILURE_REASON,
          amountMinor: order.totalMinor,
          currency: order.currency,
          idempotencyKey: idempotencyKey ?? null,
        }),
      );

      if (succeeded) {
        const now = new Date();
        await manager.update(Order, { id: order.id }, { status: 'confirmed', paymentStatus: 'paid', paidAt: now });
        if (order.couponId) await manager.update(DiscountCoupon, { id: order.couponId }, { usedAt: now });
        await manager.increment(Customer, { id: order.customerId }, 'completedOrdersCount', 1);
        await this.outbox.record(manager, 'order.paid', order.id, { orderId: order.id });
      } else {
        // The customer may try again until the payment window closes.
        await manager.update(Order, { id: order.id }, { paymentStatus: 'failed' });
      }
      return { kind: 'recorded', attempt };
    });

    if (result.kind === 'expired') throw Errors.paymentWindowExpired();
    return result.attempt;
  }
}
