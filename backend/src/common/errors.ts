/**
 * Business-rule violations raised by services. Services stay HTTP-agnostic;
 * DomainExceptionFilter maps `kind` to an HTTP status at the edge.
 */
export type DomainErrorKind = 'not_found' | 'conflict' | 'unprocessable';

export class DomainError extends Error {
  constructor(
    readonly kind: DomainErrorKind,
    readonly code: string,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'DomainError';
  }
}

export const Errors = {
  customerNotFound: () =>
    new DomainError(
      'unprocessable',
      'CUSTOMER_NOT_FOUND',
      'No customer is registered with this email address.',
    ),
  unsupportedDeliveryCountry: (country: string) =>
    new DomainError(
      'unprocessable',
      'UNSUPPORTED_DELIVERY_COUNTRY',
      `Orders cannot be delivered to "${country}". Only the United Kingdom and Ireland are supported.`,
      { country },
    ),
  unsupportedCurrency: (currency: string) =>
    new DomainError('unprocessable', 'UNSUPPORTED_CURRENCY', `Currency "${currency}" is not supported.`, {
      currency,
    }),
  productNotFound: (productId: string) =>
    new DomainError('unprocessable', 'PRODUCT_NOT_FOUND', `Product "${productId}" does not exist.`, {
      productId,
    }),
  productNotAvailableInCurrency: (productId: string, name: string, currency: string) =>
    new DomainError(
      'unprocessable',
      'PRODUCT_NOT_AVAILABLE_IN_CURRENCY',
      `"${name}" is not sold in ${currency}.`,
      { productId, currency },
    ),
  quantityLimitExceeded: (productId: string, max: number) =>
    new DomainError(
      'unprocessable',
      'QUANTITY_LIMIT_EXCEEDED',
      `At most ${max} units of one product can be ordered at once.`,
      { productId, max },
    ),
  insufficientStock: (productId: string, name: string, available: number) =>
    new DomainError(
      'conflict',
      'INSUFFICIENT_STOCK',
      available > 0
        ? `Only ${available} of "${name}" left in stock.`
        : `"${name}" is out of stock.`,
      { productId, available: Math.max(available, 0) },
    ),
  couponNotFound: (code: string) =>
    new DomainError('unprocessable', 'COUPON_NOT_FOUND', `Coupon "${code}" is not available for this customer.`, {
      code,
    }),
  couponExpired: (code: string) =>
    new DomainError('unprocessable', 'COUPON_EXPIRED', `Coupon "${code}" has expired.`, { code }),
  couponAlreadyUsed: (code: string) =>
    new DomainError(
      'conflict',
      'COUPON_ALREADY_USED',
      `Coupon "${code}" has already been used or is reserved by another unpaid order.`,
      { code },
    ),
  couponNotApplicable: (code: string, category: string) =>
    new DomainError(
      'unprocessable',
      'COUPON_NOT_APPLICABLE',
      `Coupon "${code}" only applies to ${category} products, and the order has none.`,
      { code, category },
    ),
  orderNotFound: (orderId: string) =>
    new DomainError('not_found', 'ORDER_NOT_FOUND', 'Order not found.', { orderId }),
  orderNotPayable: (paymentStatus: string) =>
    new DomainError(
      'conflict',
      'ORDER_NOT_PAYABLE',
      `The order cannot be paid because its payment status is "${paymentStatus}".`,
      { paymentStatus },
    ),
  paymentWindowExpired: () =>
    new DomainError(
      'conflict',
      'PAYMENT_WINDOW_EXPIRED',
      'The payment window for this order has closed and the order has expired.',
    ),
  orderNotRefundable: (paymentStatus: string) =>
    new DomainError(
      'conflict',
      'ORDER_NOT_REFUNDABLE',
      `Only paid orders can be refunded; payment status is "${paymentStatus}".`,
      { paymentStatus },
    ),
  notificationNotRetryable: (status: string) =>
    new DomainError(
      'conflict',
      'NOTIFICATION_NOT_RETRYABLE',
      `Only failed notifications can be re-sent; current status is "${status}".`,
      { status },
    ),
  idempotencyKeyReused: () =>
    new DomainError(
      'unprocessable',
      'IDEMPOTENCY_KEY_REUSED',
      'This Idempotency-Key was already used for a different order.',
    ),
};
