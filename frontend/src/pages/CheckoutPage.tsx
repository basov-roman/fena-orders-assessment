import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../api/client';
import type { CheckoutRequest, Quote } from '../api/types';
import { useShop } from '../cart/CartContext';
import { OrderBreakdown } from '../components/OrderBreakdown';
import { ErrorBanner, Loading, QuantityInput } from '../components/ui';
import { COUNTRY_NAMES, formatMoney, newIdempotencyKey, priceIn } from '../lib/format';

const DEMO_CUSTOMERS = [
  { email: 'alice@example.com', note: 'UK · GBP · WELCOME10, FURNITURE20, SUMMER15 (expired)' },
  { email: 'liam@example.com', note: 'Ireland · EUR · ELECTRO15, LOYAL5' },
  { email: 'emma@example.com', note: 'UK delivery · pays in EUR · no coupons' },
  { email: 'sean@example.com', note: 'Ireland · GBP · HALFPRICE (expired)' },
  { email: 'noah@example.com', note: 'UK · GBP · TECH12 (12.5% electronics)' },
];

export function CheckoutPage() {
  const shop = useShop();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const products = useQuery({ queryKey: ['products'], queryFn: api.products });
  const [couponCode, setCouponCode] = useState('');
  const [reviewed, setReviewed] = useState<{ key: string; quote: Quote } | null>(null);

  const request: CheckoutRequest = useMemo(
    () => ({
      email: shop.email.trim(),
      items: shop.lines.map(({ productId, quantity }) => ({ productId, quantity })),
      ...(couponCode.trim() ? { couponCode: couponCode.trim() } : {}),
    }),
    [shop.email, shop.lines, couponCode],
  );
  const requestKey = JSON.stringify(request);
  // One idempotency key per distinct order request: double-clicks and retries cannot create two orders.
  const idempotencyKey = useMemo(() => newIdempotencyKey(), [requestKey]);
  const quote = reviewed?.key === requestKey ? reviewed.quote : null;

  const review = useMutation({
    mutationFn: () => api.quote(request),
    onSuccess: (result) => {
      setReviewed({ key: requestKey, quote: result });
      shop.setDisplayCurrency(result.currency);
    },
  });

  const place = useMutation({
    mutationFn: () => api.placeOrder(request, idempotencyKey),
    onSuccess: (order) => {
      queryClient.setQueryData(['order', order.id], order);
      void queryClient.invalidateQueries({ queryKey: ['orders'] });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
      shop.clear();
      setCouponCode('');
      navigate(`/orders/${order.id}`);
    },
  });

  const productsById = new Map(products.data?.map((p) => [p.id, p]));

  if (shop.lines.length === 0) {
    return (
      <section>
        <h1>Checkout</h1>
        <p>
          Your cart is empty. <Link to="/">Browse products</Link>
        </p>
      </section>
    );
  }

  const onReview = (event: FormEvent) => {
    event.preventDefault();
    place.reset();
    review.mutate();
  };

  return (
    <section>
      <h1>Checkout</h1>
      <div className="checkout">
        <div className="checkout__main">
          <div className="card">
            <h2>Cart</h2>
            {products.isLoading && <Loading />}
            <ul className="cart-lines">
              {shop.lines.map((line) => {
                const product = productsById.get(line.productId);
                const price = product ? priceIn(product, shop.displayCurrency) : undefined;
                return (
                  <li key={line.productId} className="cart-line">
                    <div className="cart-line__info">
                      <strong>{product?.name ?? line.productId}</strong>
                      <span className="muted">
                        {price !== undefined
                          ? `${formatMoney(price, shop.displayCurrency)} each, excl. VAT`
                          : `Not sold in ${shop.displayCurrency}`}
                      </span>
                    </div>
                    <QuantityInput
                      label={`Quantity of ${product?.name ?? line.productId}`}
                      value={line.quantity}
                      onChange={(q) => shop.setQuantity(line.productId, q)}
                    />
                    <button type="button" className="link-button" onClick={() => shop.remove(line.productId)}>
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          <form className="card form" onSubmit={onReview} noValidate>
            <h2>Your details</h2>
            <label>
              Email address
              <input
                type="email"
                autoComplete="email"
                required
                value={shop.email}
                onChange={(e) => shop.setEmail(e.target.value)}
                placeholder="you@example.com"
              />
            </label>
            <label>
              Discount coupon <span className="muted">(optional)</span>
              <input
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                placeholder="e.g. WELCOME10"
                autoCapitalize="characters"
              />
            </label>
            <button type="submit" className="button" disabled={review.isPending || !shop.email.trim()}>
              {review.isPending ? 'Checking…' : 'Review order'}
            </button>
            <ErrorBanner error={review.error} />

            <details className="demo-hint">
              <summary>Demo customers (seed data)</summary>
              <ul>
                {DEMO_CUSTOMERS.map((c) => (
                  <li key={c.email}>
                    <button type="button" className="link-button" onClick={() => shop.setEmail(c.email)}>
                      {c.email}
                    </button>{' '}
                    <span className="muted">{c.note}</span>
                  </li>
                ))}
              </ul>
            </details>
          </form>
        </div>

        <aside className="checkout__summary card">
          <h2>Order review</h2>
          {!quote && <p className="muted">Enter your email and select “Review order” to see VAT and the total payable.</p>}
          {quote && (
            <>
              <p>
                {quote.customer.name} · Delivery to {COUNTRY_NAMES[quote.customer.deliveryCountry] ?? quote.customer.deliveryCountry} ·
                Paid in {quote.currency}
              </p>
              <OrderBreakdown
                items={quote.items}
                totals={quote.totals}
                currency={quote.currency}
                coupon={quote.coupon}
                deliveryCountry={quote.customer.deliveryCountry}
              />
              <p className="muted small">
                Stock is reserved when you place the order. You will have {Math.round(quote.paymentWindowSeconds / 60)} minutes
                to pay.
              </p>
              <button
                type="button"
                className="button button--primary button--block"
                disabled={place.isPending}
                onClick={() => place.mutate()}
              >
                {place.isPending ? 'Placing order…' : `Place order · ${formatMoney(quote.totals.totalMinor, quote.currency)}`}
              </button>
              <ErrorBanner error={place.error} />
            </>
          )}
        </aside>
      </div>
    </section>
  );
}
