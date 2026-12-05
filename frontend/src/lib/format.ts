import type { Currency, NotificationType, OrderStatus, PaymentStatus, Product } from '../api/types';

const moneyFormatters = new Map<string, Intl.NumberFormat>();

/** 24999 + GBP -> "£249.99". All amounts from the API are integers in minor units. */
export function formatMoney(minor: number, currency: Currency): string {
  let formatter = moneyFormatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-GB', { style: 'currency', currency });
    moneyFormatters.set(currency, formatter);
  }
  return formatter.format(minor / 100);
}

export function formatPercent(bps: number): string {
  return `${bps / 100}%`;
}

export function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}

export function priceIn(product: Product, currency: Currency): number | undefined {
  return currency === 'GBP' ? product.priceList.gbpMinor : product.priceList.eurMinor;
}

export const COUNTRY_NAMES: Record<string, string> = { GB: 'United Kingdom', IE: 'Ireland' };

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending_payment: 'Awaiting payment',
  confirmed: 'Confirmed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  pending: 'Unpaid',
  failed: 'Payment failed',
  paid: 'Paid',
  expired: 'Expired',
  refund_pending: 'Refund in progress',
  refunded: 'Refunded',
};

export const NOTIFICATION_LABELS: Record<NotificationType, string> = {
  order_confirmation: 'Order confirmation email',
  refund_confirmation: 'Refund confirmation email',
};

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger';

export const PAYMENT_STATUS_TONES: Record<PaymentStatus, Tone> = {
  pending: 'info',
  failed: 'warning',
  paid: 'success',
  expired: 'neutral',
  refund_pending: 'info',
  refunded: 'neutral',
};

export const ORDER_STATUS_TONES: Record<OrderStatus, Tone> = {
  pending_payment: 'info',
  confirmed: 'success',
  cancelled: 'neutral',
  refunded: 'neutral',
};

/** Stock label for the catalogue; mirrors the backend rules (inStock + allowSellingWhenOutOfStock). */
export function stockLabel(product: Product): { text: string; tone: Tone; orderable: boolean } {
  if (product.inStock > 0) {
    if (product.inStock <= 3) return { text: `Only ${product.inStock} left`, tone: 'warning', orderable: true };
    return { text: `${product.inStock} in stock`, tone: 'success', orderable: true };
  }
  if (product.allowSellingWhenOutOfStock) return { text: 'Made to order', tone: 'info', orderable: true };
  return { text: 'Out of stock', tone: 'danger', orderable: false };
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}
