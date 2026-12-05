import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { PaymentStatus } from '../api/types';
import { useShop } from '../cart/CartContext';
import { ErrorBanner, Loading, OrderStatusBadge, PaymentStatusBadge } from '../components/ui';
import { formatDateTime, formatMoney, PAYMENT_STATUS_LABELS } from '../lib/format';

const PAGE_SIZE = 10;

export function OrdersPage() {
  const shop = useShop();
  const [emailInput, setEmailInput] = useState(shop.email);
  const [email, setEmail] = useState(shop.email.trim());
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | ''>('');
  const [page, setPage] = useState(1);

  const orders = useQuery({
    queryKey: ['orders', email, paymentStatus, page],
    queryFn: () => api.orders({ email, paymentStatus, page, pageSize: PAGE_SIZE }),
    placeholderData: keepPreviousData,
    refetchInterval: 5_000, // statuses change in the background (expiry, refunds)
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setEmail(emailInput.trim());
    setPage(1);
  };

  const totalPages = orders.data ? Math.max(1, Math.ceil(orders.data.total / PAGE_SIZE)) : 1;

  return (
    <section>
      <h1>Orders</h1>
      <form className="filters" onSubmit={onSubmit}>
        <label>
          Customer email
          <input
            type="email"
            value={emailInput}
            onChange={(e) => setEmailInput(e.target.value)}
            placeholder="All customers"
          />
        </label>
        <label>
          Payment status
          <select
            value={paymentStatus}
            onChange={(e) => {
              setPaymentStatus(e.target.value as PaymentStatus | '');
              setPage(1);
            }}
          >
            <option value="">All</option>
            {Object.entries(PAYMENT_STATUS_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="button">
          Apply
        </button>
      </form>

      {orders.isLoading && <Loading />}
      <ErrorBanner error={orders.error} />

      {orders.data && orders.data.items.length === 0 && (
        <p className="muted">
          No orders found. <Link to="/">Start shopping</Link>
        </p>
      )}

      {orders.data && orders.data.items.length > 0 && (
        <table className="orders-table">
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Placed</th>
              <th scope="col">Customer</th>
              <th scope="col">Status</th>
              <th scope="col">Payment</th>
              <th scope="col" className="num">
                Total
              </th>
            </tr>
          </thead>
          <tbody>
            {orders.data.items.map((order) => (
              <tr key={order.id}>
                <td data-label="Order">
                  <Link to={`/orders/${order.id}`}>{order.reference}</Link>
                  <div className="muted small">{order.itemCount} item(s)</div>
                </td>
                <td data-label="Placed">{formatDateTime(order.createdAt)}</td>
                <td data-label="Customer">
                  {order.customerName}
                  <div className="muted small">{order.customerEmail}</div>
                </td>
                <td data-label="Status">
                  <OrderStatusBadge status={order.status} />
                </td>
                <td data-label="Payment">
                  <PaymentStatusBadge status={order.paymentStatus} />
                </td>
                <td data-label="Total" className="num">
                  {formatMoney(order.totalMinor, order.currency)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {orders.data && totalPages > 1 && (
        <nav className="pagination" aria-label="Pagination">
          <button type="button" className="button" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </button>
          <span>
            Page {page} of {totalPages}
          </span>
          <button type="button" className="button" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
            Next
          </button>
        </nav>
      )}
    </section>
  );
}
