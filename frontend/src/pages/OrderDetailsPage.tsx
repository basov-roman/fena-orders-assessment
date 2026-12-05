import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../api/client';
import type { OrderDetails } from '../api/types';
import { Countdown } from '../components/Countdown';
import { OrderBreakdown } from '../components/OrderBreakdown';
import { Badge, ErrorBanner, Loading, OrderStatusBadge, PaymentStatusBadge } from '../components/ui';
import { COUNTRY_NAMES, formatDateTime, formatMoney, newIdempotencyKey, NOTIFICATION_LABELS } from '../lib/format';

/** Keep polling while something can still change in the background (expiry, refund, emails). */
export function needsPolling(order: OrderDetails | undefined): boolean {
  if (!order) return false;
  if (['pending', 'failed', 'refund_pending'].includes(order.paymentStatus)) return true;
  if (order.paymentStatus === 'paid' && !order.notifications.some((n) => n.type === 'order_confirmation' && n.status !== 'pending')) {
    return true;
  }
  if (order.paymentStatus === 'refunded' && !order.notifications.some((n) => n.type === 'refund_confirmation' && n.status !== 'pending')) {
    return true;
  }
  return order.notifications.some((n) => n.status === 'pending');
}

export function OrderDetailsPage() {
  const { id = '' } = useParams();
  const queryClient = useQueryClient();
  const payKey = useRef(newIdempotencyKey());

  const order = useQuery({
    queryKey: ['order', id],
    queryFn: () => api.order(id),
    refetchInterval: (query) => (needsPolling(query.state.data) ? 2_000 : false),
  });

  const onOrderUpdated = (updated: OrderDetails) => {
    queryClient.setQueryData(['order', id], updated);
    void queryClient.invalidateQueries({ queryKey: ['orders'] });
  };

  const pay = useMutation({
    mutationFn: (outcome: 'success' | 'failure') => api.pay(id, outcome, payKey.current),
    onSuccess: (result) => onOrderUpdated(result.order),
    onSettled: () => {
      payKey.current = newIdempotencyKey(); // next click is a new attempt
      void order.refetch();
    },
  });
  const refund = useMutation({ mutationFn: () => api.refund(id), onSuccess: onOrderUpdated, onError: () => void order.refetch() });
  const retryEmail = useMutation({
    mutationFn: (type: string) => api.retryNotification(id, type),
    onSuccess: onOrderUpdated,
  });

  if (order.isLoading) return <Loading />;
  if (order.error || !order.data) {
    return (
      <section>
        <ErrorBanner error={order.error ?? new Error('Order not found')} />
        <Link to="/orders">Back to orders</Link>
      </section>
    );
  }

  const o = order.data;
  const canPay = o.availableActions.includes('pay');
  const canRefund = o.availableActions.includes('refund');
  const lastFailure = [...o.paymentAttempts].reverse().find((a) => a.outcome === 'failed');
  const busy = pay.isPending || refund.isPending;

  return (
    <section className="order-page">
      <Link to="/orders" className="back-link">
        ← All orders
      </Link>
      <div className="page-head">
        <h1>Order {o.reference}</h1>
        <div className="badges">
          <OrderStatusBadge status={o.status} />
          <PaymentStatusBadge status={o.paymentStatus} />
        </div>
      </div>
      <p className="muted">
        Placed {formatDateTime(o.createdAt)} by {o.customer.name} ({o.customer.email}) · Delivery to{' '}
        {COUNTRY_NAMES[o.customer.deliveryCountry] ?? o.customer.deliveryCountry}
      </p>

      <div className="order-layout">
        <div className="order-layout__main">
          {canPay && (
            <div className="card panel panel--action">
              <h2>Payment</h2>
              <p>
                Pay {formatMoney(o.totals.totalMinor, o.currency)} within{' '}
                <Countdown deadline={o.expiresAt} serverTime={o.serverTime} />, otherwise the order expires and the
                items are released.
              </p>
              {o.paymentStatus === 'failed' && lastFailure && (
                <div className="alert alert--warning">Last attempt failed: {lastFailure.failureReason}. You can try again.</div>
              )}
              <div className="button-row">
                <button type="button" className="button button--primary" disabled={busy} onClick={() => pay.mutate('success')}>
                  Simulate successful payment
                </button>
                <button type="button" className="button button--danger-outline" disabled={busy} onClick={() => pay.mutate('failure')}>
                  Simulate failed payment
                </button>
              </div>
              <ErrorBanner error={pay.error} />
            </div>
          )}

          {o.paymentStatus === 'expired' && (
            <div className="alert alert--neutral">
              This order expired at {formatDateTime(o.expiredAt ?? o.expiresAt)} because it was not paid within the payment
              window. Reserved stock and coupons were released.
            </div>
          )}

          {(canRefund || o.paymentStatus === 'refund_pending') && (
            <div className="card panel">
              <h2>Refund</h2>
              {o.paymentStatus === 'refund_pending' ? (
                <p>
                  <Badge tone="info">Processing</Badge> Your full refund of {formatMoney(o.totals.totalMinor, o.currency)} is
                  being processed.
                </p>
              ) : (
                <>
                  <p>Request a full refund of {formatMoney(o.totals.totalMinor, o.currency)}.</p>
                  <button
                    type="button"
                    className="button"
                    disabled={busy}
                    onClick={() => {
                      if (window.confirm(`Refund ${formatMoney(o.totals.totalMinor, o.currency)} for order ${o.reference}?`)) {
                        refund.mutate();
                      }
                    }}
                  >
                    {refund.isPending ? 'Requesting…' : 'Request full refund'}
                  </button>
                </>
              )}
              <ErrorBanner error={refund.error} />
            </div>
          )}

          <div className="card">
            <h2>Items</h2>
            <OrderBreakdown
              items={o.items}
              totals={o.totals}
              currency={o.currency}
              coupon={o.coupon}
              deliveryCountry={o.customer.deliveryCountry}
              totalLabel={o.paidAt ? 'Total paid' : 'Total payable'}
            />
          </div>
        </div>

        <aside className="order-layout__side">
          <div className="card">
            <h2>Activity</h2>
            <Timeline order={o} onRetryEmail={(type) => retryEmail.mutate(type)} retrying={retryEmail.isPending} />
            <ErrorBanner error={retryEmail.error} />
          </div>
        </aside>
      </div>
    </section>
  );
}

function Timeline({
  order,
  onRetryEmail,
  retrying,
}: {
  order: OrderDetails;
  onRetryEmail: (type: string) => void;
  retrying: boolean;
}) {
  const money = (minor: number) => formatMoney(minor, order.currency);
  const events: Array<{ at: string; text: string; tone?: 'success' | 'danger' | 'info' }> = [
    { at: order.createdAt, text: `Order placed · ${money(order.totals.totalMinor)}` },
    ...order.paymentAttempts.map((a) => ({
      at: a.createdAt,
      text: a.outcome === 'succeeded' ? 'Payment succeeded' : `Payment failed: ${a.failureReason}`,
      tone: a.outcome === 'succeeded' ? ('success' as const) : ('danger' as const),
    })),
    ...(order.expiredAt ? [{ at: order.expiredAt, text: 'Order expired (not paid in time)' }] : []),
    ...order.refunds.flatMap((r) => [
      { at: r.createdAt, text: 'Full refund requested', tone: 'info' as const },
      ...(r.completedAt ? [{ at: r.completedAt, text: `Refunded ${money(r.amountMinor)}`, tone: 'success' as const }] : []),
      ...(r.status === 'failed' ? [{ at: r.createdAt, text: `Refund failed: ${r.lastError}`, tone: 'danger' as const }] : []),
    ]),
  ].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime());

  const expectedEmails = [
    ...(order.paidAt ? (['order_confirmation'] as const) : []),
    ...(order.refundedAt ? (['refund_confirmation'] as const) : []),
  ];

  return (
    <>
      <ol className="timeline">
        {events.map((event, index) => (
          <li key={index} className={event.tone ? `timeline__item timeline__item--${event.tone}` : 'timeline__item'}>
            <span className="timeline__time">{formatDateTime(event.at)}</span>
            <span>{event.text}</span>
          </li>
        ))}
      </ol>
      {expectedEmails.length > 0 && (
        <>
          <h3>Emails</h3>
          <ul className="emails">
            {expectedEmails.map((type) => {
              const n = order.notifications.find((x) => x.type === type);
              return (
                <li key={type}>
                  <span>{NOTIFICATION_LABELS[type]}</span>{' '}
                  {!n || n.status === 'pending' ? (
                    <Badge tone="info">
                      {n && n.attempts > 0 ? `Retrying (attempt ${n.attempts})` : 'Queued'}
                    </Badge>
                  ) : n.status === 'sent' ? (
                    <Badge tone="success">Sent {n.sentAt ? formatDateTime(n.sentAt) : ''}</Badge>
                  ) : (
                    <>
                      <Badge tone="danger">Failed after {n.attempts} attempts</Badge>{' '}
                      <button type="button" className="link-button" disabled={retrying} onClick={() => onRetryEmail(type)}>
                        Re-send
                      </button>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="muted small">
            Emails are sent in the background and retried automatically; delivery problems never affect the payment.
          </p>
        </>
      )}
    </>
  );
}
