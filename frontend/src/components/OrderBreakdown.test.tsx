import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { OrderDetails } from '../api/types';
import { needsPolling } from '../pages/OrderDetailsPage';
import { OrderBreakdown } from './OrderBreakdown';

afterEach(cleanup);

describe('OrderBreakdown', () => {
  it('shows the discount, the VAT rate of the delivery country and the total', () => {
    render(
      <OrderBreakdown
        currency="EUR"
        deliveryCountry="IE"
        coupon={{ code: 'ELECTRO15', discountPercentage: 15, category: 'electronics' }}
        items={[
          {
            productId: 'h',
            productName: 'Headphones',
            category: 'electronics',
            unitPriceMinor: 22900,
            quantity: 1,
            subtotalMinor: 22900,
            discountMinor: 3435,
            netMinor: 19465,
            discountApplied: true,
          },
        ]}
        totals={{ subtotalMinor: 22900, discountMinor: 3435, netMinor: 19465, vatRateBps: 2300, vatMinor: 4477, totalMinor: 23942 }}
      />,
    );

    expect(screen.getByText('VAT 23% (IE)')).toBeTruthy();
    expect(screen.getByText('−€34.35')).toBeTruthy();
    expect(screen.getByText('€239.42')).toBeTruthy();
    expect(screen.getByText('Total payable')).toBeTruthy();
  });
});

describe('needsPolling', () => {
  const base = { paymentStatus: 'paid', notifications: [] } as unknown as OrderDetails;

  it('polls while the order waits for payment (it may expire) or for a refund', () => {
    expect(needsPolling({ ...base, paymentStatus: 'pending' })).toBe(true);
    expect(needsPolling({ ...base, paymentStatus: 'refund_pending' })).toBe(true);
  });

  it('polls a paid order until its confirmation email is settled', () => {
    expect(needsPolling(base)).toBe(true);
    expect(
      needsPolling({
        ...base,
        notifications: [{ type: 'order_confirmation', status: 'sent', recipient: 'a', attempts: 1, lastError: null, sentAt: null }],
      }),
    ).toBe(false);
  });

  it('stops polling expired orders', () => {
    expect(needsPolling({ ...base, paymentStatus: 'expired' })).toBe(false);
  });
});
