import type { CouponSummary, Currency, OrderLine, Totals } from '../api/types';
import { formatMoney, formatPercent } from '../lib/format';

/** Line items + discount + VAT + total. Used for the pre-order review and on the order page. */
export function OrderBreakdown({
  items,
  totals,
  currency,
  coupon,
  deliveryCountry,
  totalLabel = 'Total payable',
}: {
  items: OrderLine[];
  totals: Totals;
  currency: Currency;
  coupon: CouponSummary | null;
  deliveryCountry: string;
  totalLabel?: string;
}) {
  const money = (minor: number) => formatMoney(minor, currency);
  return (
    <div className="breakdown">
      <table className="lines">
        <thead>
          <tr>
            <th scope="col">Product</th>
            <th scope="col" className="num">
              Unit price
            </th>
            <th scope="col" className="num">
              Qty
            </th>
            <th scope="col" className="num">
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((line) => (
            <tr key={line.productId}>
              <td data-label="Product">
                {line.productName}
                {line.discountApplied && (
                  <div className="discount-note">
                    −{money(line.discountMinor)} with {coupon?.code}
                  </div>
                )}
              </td>
              <td data-label="Unit price" className="num">
                {money(line.unitPriceMinor)}
              </td>
              <td data-label="Qty" className="num">
                {line.quantity}
              </td>
              <td data-label="Amount" className="num">
                {line.discountApplied && <s className="muted">{money(line.subtotalMinor)}</s>} {money(line.netMinor)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <dl className="totals">
        <dt>Subtotal (excl. VAT)</dt>
        <dd>{money(totals.subtotalMinor)}</dd>
        {coupon && (
          <>
            <dt>
              Discount <span className="code">{coupon.code}</span> {coupon.discountPercentage}%
              {coupon.category ? ` on ${coupon.category}` : ''}
            </dt>
            <dd>−{money(totals.discountMinor)}</dd>
          </>
        )}
        <dt>
          VAT {formatPercent(totals.vatRateBps)} ({deliveryCountry})
        </dt>
        <dd>{money(totals.vatMinor)}</dd>
        <dt className="grand">{totalLabel}</dt>
        <dd className="grand">{money(totals.totalMinor)}</dd>
      </dl>
    </div>
  );
}
