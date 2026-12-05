import type { CheckoutRequest, OrderDetails, OrderList, PaymentStatus, Product, Quote } from './types';

/** Error returned by the API: { statusCode, code, message, details } or Nest's validation shape. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details: Record<string, unknown> | null = null,
  ) {
    super(message);
  }
}

async function request<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...headers },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = Array.isArray(payload?.message)
      ? payload.message.join('; ')
      : (payload?.message ?? `Request failed (${response.status})`);
    throw new ApiError(response.status, payload?.code ?? 'HTTP_ERROR', message, payload?.details ?? null);
  }
  return payload as T;
}

export const api = {
  products: () => request<Product[]>('GET', '/products'),

  quote: (body: CheckoutRequest) => request<Quote>('POST', '/orders/quote', body),

  /** The idempotency key makes a double-click or a retried request create only one order. */
  placeOrder: (body: CheckoutRequest, idempotencyKey: string) =>
    request<OrderDetails>('POST', '/orders', body, { 'Idempotency-Key': idempotencyKey }),

  orders: (params: { email?: string; paymentStatus?: PaymentStatus | ''; page?: number; pageSize?: number }) => {
    const query = new URLSearchParams();
    if (params.email) query.set('email', params.email);
    if (params.paymentStatus) query.set('paymentStatus', params.paymentStatus);
    query.set('page', String(params.page ?? 1));
    query.set('pageSize', String(params.pageSize ?? 20));
    return request<OrderList>('GET', `/orders?${query}`);
  },

  order: (id: string) => request<OrderDetails>('GET', `/orders/${id}`),

  pay: (id: string, outcome: 'success' | 'failure', idempotencyKey: string) =>
    request<{ order: OrderDetails }>('POST', `/orders/${id}/payments`, { outcome }, { 'Idempotency-Key': idempotencyKey }),

  refund: (id: string) => request<OrderDetails>('POST', `/orders/${id}/refund`),

  retryNotification: (id: string, type: string) =>
    request<OrderDetails>('POST', `/orders/${id}/notifications/${type}/retry`),
};
