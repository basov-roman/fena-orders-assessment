/**
 * Response shapes. Classes (not interfaces) so the Swagger plugin can document them.
 * All money values are integers in minor units of `currency`.
 */
import type { CurrencyCode, ProductCategory } from '../../common/domain';
import type { NotificationStatus, NotificationType } from '../../notifications/notification.entity';
import type { OrderAction, OrderStatus, PaymentStatus } from '../order-status';
import type { PaymentOutcome } from '../entities/payment-attempt.entity';
import type { RefundStatus } from '../entities/refund.entity';

export class OrderLineDto {
  productId: string;
  productName: string;
  category: ProductCategory | null;
  unitPriceMinor: number;
  quantity: number;
  subtotalMinor: number;
  discountMinor: number;
  netMinor: number;
  discountApplied: boolean;
}

export class CouponSummaryDto {
  code: string;
  discountPercentage: number;
  category: ProductCategory | null;
}

export class OrderTotalsDto {
  subtotalMinor: number;
  discountMinor: number;
  netMinor: number;
  /** Basis points: 2000 = 20%. */
  vatRateBps: number;
  vatMinor: number;
  totalMinor: number;
}

export class CustomerSummaryDto {
  name: string;
  email: string;
  deliveryCountry: string;
}

export class QuoteDto {
  customer: CustomerSummaryDto;
  currency: CurrencyCode;
  items: OrderLineDto[];
  coupon: CouponSummaryDto | null;
  totals: OrderTotalsDto;
  /** How long the customer has to pay once the order is placed. */
  paymentWindowSeconds: number;
}

export class PaymentAttemptDto {
  id: string;
  outcome: PaymentOutcome;
  failureReason: string | null;
  amountMinor: number;
  createdAt: Date;
}

export class RefundDto {
  id: string;
  status: RefundStatus;
  amountMinor: number;
  attempts: number;
  lastError: string | null;
  createdAt: Date;
  completedAt: Date | null;
}

export class NotificationDto {
  type: NotificationType;
  status: NotificationStatus;
  recipient: string;
  attempts: number;
  lastError: string | null;
  sentAt: Date | null;
}

export class OrderSummaryDto {
  id: string;
  reference: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customerName: string;
  customerEmail: string;
  currency: CurrencyCode;
  totalMinor: number;
  itemCount: number;
  createdAt: Date;
  expiresAt: Date;
}

export class OrderListDto {
  items: OrderSummaryDto[];
  total: number;
  page: number;
  pageSize: number;
}

export class OrderDetailsDto {
  id: string;
  reference: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customer: CustomerSummaryDto;
  currency: CurrencyCode;
  items: OrderLineDto[];
  coupon: CouponSummaryDto | null;
  totals: OrderTotalsDto;
  createdAt: Date;
  expiresAt: Date;
  paidAt: Date | null;
  expiredAt: Date | null;
  refundedAt: Date | null;
  paymentAttempts: PaymentAttemptDto[];
  refunds: RefundDto[];
  notifications: NotificationDto[];
  /** What the customer can do now; the UI renders buttons from this list. */
  availableActions: OrderAction[];
  /** Server time, so the client can show an accurate payment countdown. */
  serverTime: Date;
}

export class PaymentResultDto {
  attempt: PaymentAttemptDto;
  order: OrderDetailsDto;
}
