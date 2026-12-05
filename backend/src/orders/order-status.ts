/**
 * Two statuses are tracked, as the brief asks for both:
 *  - OrderStatus: the business lifecycle of the order.
 *  - PaymentStatus: where the money is.
 *
 *  pending_payment / pending ──pay ok──▶ confirmed / paid ──refund──▶ confirmed / refund_pending ──▶ refunded / refunded
 *          │   ▲                                                              │ (refund failed after retries)
 *          │   └─ pay failed ─ pending_payment / failed (can retry)           └──────▶ confirmed / paid
 *          └── 10 min without payment ──▶ cancelled / expired
 */
export const ORDER_STATUSES = ['pending_payment', 'confirmed', 'cancelled', 'refunded'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const PAYMENT_STATUSES = ['pending', 'failed', 'paid', 'expired', 'refund_pending', 'refunded'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

/** Payment statuses in which the order still waits for money and is subject to expiry. */
export const AWAITING_PAYMENT: readonly PaymentStatus[] = ['pending', 'failed'];

export type OrderAction = 'pay' | 'refund';

/** Server-side source of truth for what the UI may offer; the client never re-implements these rules. */
export function availableActions(
  order: { paymentStatus: PaymentStatus; expiresAt: Date },
  now: Date = new Date(),
): OrderAction[] {
  if (AWAITING_PAYMENT.includes(order.paymentStatus) && order.expiresAt.getTime() > now.getTime()) {
    return ['pay'];
  }
  if (order.paymentStatus === 'paid') {
    return ['refund'];
  }
  return [];
}
