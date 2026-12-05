/** Mirrors the backend response DTOs (backend/src/orders/dto/order-responses.ts). Money is in minor units. */

export type Currency = 'GBP' | 'EUR';
export type Category = 'furniture' | 'electronics' | null;
export type OrderStatus = 'pending_payment' | 'confirmed' | 'cancelled' | 'refunded';
export type PaymentStatus = 'pending' | 'failed' | 'paid' | 'expired' | 'refund_pending' | 'refunded';
export type OrderAction = 'pay' | 'refund';
export type NotificationType = 'order_confirmation' | 'refund_confirmation';

export interface Product {
  id: string;
  name: string;
  shortDescription: string;
  inStock: number;
  allowSellingWhenOutOfStock: boolean;
  category: Category;
  priceList: { gbpMinor?: number; eurMinor?: number };
}

export interface OrderLine {
  productId: string;
  productName: string;
  category: Category;
  unitPriceMinor: number;
  quantity: number;
  subtotalMinor: number;
  discountMinor: number;
  netMinor: number;
  discountApplied: boolean;
}

export interface Totals {
  subtotalMinor: number;
  discountMinor: number;
  netMinor: number;
  vatRateBps: number;
  vatMinor: number;
  totalMinor: number;
}

export interface CouponSummary {
  code: string;
  discountPercentage: number;
  category: Category;
}

export interface CustomerSummary {
  name: string;
  email: string;
  deliveryCountry: string;
}

export interface Quote {
  customer: CustomerSummary;
  currency: Currency;
  items: OrderLine[];
  coupon: CouponSummary | null;
  totals: Totals;
  paymentWindowSeconds: number;
}

export interface PaymentAttempt {
  id: string;
  outcome: 'succeeded' | 'failed';
  failureReason: string | null;
  amountMinor: number;
  createdAt: string;
}

export interface Refund {
  id: string;
  status: 'pending' | 'succeeded' | 'failed';
  amountMinor: number;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  completedAt: string | null;
}

export interface NotificationInfo {
  type: NotificationType;
  status: 'pending' | 'sent' | 'failed';
  recipient: string;
  attempts: number;
  lastError: string | null;
  sentAt: string | null;
}

export interface OrderDetails {
  id: string;
  reference: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customer: CustomerSummary;
  currency: Currency;
  items: OrderLine[];
  coupon: CouponSummary | null;
  totals: Totals;
  createdAt: string;
  expiresAt: string;
  paidAt: string | null;
  expiredAt: string | null;
  refundedAt: string | null;
  paymentAttempts: PaymentAttempt[];
  refunds: Refund[];
  notifications: NotificationInfo[];
  availableActions: OrderAction[];
  serverTime: string;
}

export interface OrderSummary {
  id: string;
  reference: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  customerName: string;
  customerEmail: string;
  currency: Currency;
  totalMinor: number;
  itemCount: number;
  createdAt: string;
  expiresAt: string;
}

export interface OrderList {
  items: OrderSummary[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CheckoutRequest {
  email: string;
  items: Array<{ productId: string; quantity: number }>;
  couponCode?: string;
}
