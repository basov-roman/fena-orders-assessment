import type { Notification } from '../notifications/notification.entity';
import type { PreparedCheckout } from './checkout.service';
import type {
  OrderDetailsDto,
  OrderLineDto,
  OrderSummaryDto,
  PaymentAttemptDto,
  QuoteDto,
  RefundDto,
} from './dto/order-responses';
import type { OrderItem } from './entities/order-item.entity';
import type { Order } from './entities/order.entity';
import type { PaymentAttempt } from './entities/payment-attempt.entity';
import type { Refund } from './entities/refund.entity';
import { availableActions } from './order-status';

export function toQuoteDto(prepared: PreparedCheckout, paymentWindowSeconds: number): QuoteDto {
  const { pricing, coupon, customer } = prepared;
  return {
    customer: { name: customer.name, email: customer.email, deliveryCountry: prepared.deliveryCountry },
    currency: prepared.currency,
    items: pricing.lines.map((line) => ({
      productId: line.productId,
      productName: line.productName,
      category: line.category,
      unitPriceMinor: line.unitPriceMinor,
      quantity: line.quantity,
      subtotalMinor: line.subtotalMinor,
      discountMinor: line.discountMinor,
      netMinor: line.netMinor,
      discountApplied: line.discountApplied,
    })),
    coupon: coupon
      ? { code: coupon.code, discountPercentage: coupon.discountPercentage, category: coupon.category }
      : null,
    totals: {
      subtotalMinor: pricing.subtotalMinor,
      discountMinor: pricing.discountMinor,
      netMinor: pricing.netMinor,
      vatRateBps: pricing.vatRateBps,
      vatMinor: pricing.vatMinor,
      totalMinor: pricing.totalMinor,
    },
    paymentWindowSeconds,
  };
}

function toLineDto(item: OrderItem): OrderLineDto {
  return {
    productId: item.productId,
    productName: item.productName,
    category: item.productCategory,
    unitPriceMinor: item.unitPriceMinor,
    quantity: item.quantity,
    subtotalMinor: item.subtotalMinor,
    discountMinor: item.discountMinor,
    netMinor: item.netMinor,
    discountApplied: item.discountMinor > 0,
  };
}

export function toPaymentAttemptDto(attempt: PaymentAttempt): PaymentAttemptDto {
  return {
    id: attempt.id,
    outcome: attempt.outcome,
    failureReason: attempt.failureReason,
    amountMinor: attempt.amountMinor,
    createdAt: attempt.createdAt,
  };
}

function toRefundDto(refund: Refund): RefundDto {
  return {
    id: refund.id,
    status: refund.status,
    amountMinor: refund.amountMinor,
    attempts: refund.attempts,
    lastError: refund.lastError,
    createdAt: refund.createdAt,
    completedAt: refund.completedAt,
  };
}

const byCreatedAt = (a: { createdAt: Date }, b: { createdAt: Date }) => a.createdAt.getTime() - b.createdAt.getTime();

export function toOrderDetailsDto(order: Order, notifications: Notification[], now = new Date()): OrderDetailsDto {
  return {
    id: order.id,
    reference: order.reference,
    status: order.status,
    paymentStatus: order.paymentStatus,
    customer: { name: order.customerName, email: order.customerEmail, deliveryCountry: order.deliveryCountry },
    currency: order.currency,
    items: [...order.items].sort((a, b) => a.productName.localeCompare(b.productName)).map(toLineDto),
    coupon: order.couponCode
      ? {
          code: order.couponCode,
          discountPercentage: order.couponDiscountPercentage ?? 0,
          category: order.couponCategory,
        }
      : null,
    totals: {
      subtotalMinor: order.subtotalMinor,
      discountMinor: order.discountMinor,
      netMinor: order.netMinor,
      vatRateBps: order.vatRateBps,
      vatMinor: order.vatMinor,
      totalMinor: order.totalMinor,
    },
    createdAt: order.createdAt,
    expiresAt: order.expiresAt,
    paidAt: order.paidAt,
    expiredAt: order.expiredAt,
    refundedAt: order.refundedAt,
    paymentAttempts: [...(order.paymentAttempts ?? [])].sort(byCreatedAt).map(toPaymentAttemptDto),
    refunds: [...(order.refunds ?? [])].sort(byCreatedAt).map(toRefundDto),
    notifications: notifications.map((n) => ({
      type: n.type,
      status: n.status,
      recipient: n.recipient,
      attempts: n.attempts,
      lastError: n.lastError,
      sentAt: n.sentAt,
    })),
    availableActions: availableActions(order, now),
    serverTime: now,
  };
}

export function toOrderSummaryDto(order: Order, itemCount: number): OrderSummaryDto {
  return {
    id: order.id,
    reference: order.reference,
    status: order.status,
    paymentStatus: order.paymentStatus,
    customerName: order.customerName,
    customerEmail: order.customerEmail,
    currency: order.currency,
    totalMinor: order.totalMinor,
    itemCount,
    createdAt: order.createdAt,
    expiresAt: order.expiresAt,
  };
}
