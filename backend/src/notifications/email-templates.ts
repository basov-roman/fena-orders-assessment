import { formatBps, formatMoney } from '../common/money';
import type { Order } from '../orders/entities/order.entity';
import type { EmailMessage } from './email-sender';

type Content = Omit<EmailMessage, 'to'>;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function summaryRows(order: Order): Array<[string, string]> {
  const money = (minor: number) => formatMoney(minor, order.currency);
  const rows: Array<[string, string]> = [['Subtotal (excl. VAT)', money(order.subtotalMinor)]];
  if (order.discountMinor > 0) {
    rows.push([`Discount (${order.couponCode}, ${order.couponDiscountPercentage}%)`, `−${money(order.discountMinor)}`]);
  }
  rows.push([`VAT ${formatBps(order.vatRateBps)} (${order.deliveryCountry})`, money(order.vatMinor)]);
  rows.push(['Total paid', money(order.totalMinor)]);
  return rows;
}

export function orderConfirmationEmail(order: Order): Content {
  const money = (minor: number) => formatMoney(minor, order.currency);
  const lines = order.items.map((item) => ({
    label: `${item.quantity} × ${item.productName}`,
    amount: money(item.netMinor),
    note: item.discountMinor > 0 ? ` (discount −${money(item.discountMinor)})` : '',
  }));

  const text = [
    `Hi ${order.customerName},`,
    '',
    `Thank you for your order ${order.reference}. Your payment has been received.`,
    '',
    ...lines.map((l) => `  ${l.label}: ${l.amount}${l.note}`),
    '',
    ...summaryRows(order).map(([label, value]) => `${label}: ${value}`),
    '',
    `Delivery country: ${order.deliveryCountry}`,
  ].join('\n');

  const html = `
  <div style="font-family: Arial, sans-serif; max-width: 560px">
    <h2>Thank you for your order</h2>
    <p>Hi ${escapeHtml(order.customerName)}, we have received your payment for order <strong>${order.reference}</strong>.</p>
    <table style="width:100%; border-collapse: collapse">
      ${lines
        .map(
          (l) =>
            `<tr><td style="padding:4px 0">${escapeHtml(l.label)}<small>${escapeHtml(l.note)}</small></td><td style="text-align:right">${l.amount}</td></tr>`,
        )
        .join('')}
      <tr><td colspan="2"><hr></td></tr>
      ${summaryRows(order)
        .map(
          ([label, value], i, all) =>
            `<tr${i === all.length - 1 ? ' style="font-weight:bold"' : ''}><td style="padding:2px 0">${escapeHtml(label)}</td><td style="text-align:right">${value}</td></tr>`,
        )
        .join('')}
    </table>
    <p>Delivery country: ${order.deliveryCountry}</p>
  </div>`;

  return { subject: `Order confirmation ${order.reference}`, text, html };
}

export function refundConfirmationEmail(order: Order): Content {
  const amount = formatMoney(order.totalMinor, order.currency);
  const text = [
    `Hi ${order.customerName},`,
    '',
    `Your refund of ${amount} for order ${order.reference} has been processed.`,
    'It may take a few business days to appear on your statement.',
  ].join('\n');
  const html = `
  <div style="font-family: Arial, sans-serif; max-width: 560px">
    <h2>Your refund has been processed</h2>
    <p>Hi ${escapeHtml(order.customerName)}, we have refunded <strong>${amount}</strong> for order <strong>${order.reference}</strong>.</p>
    <p>It may take a few business days to appear on your statement.</p>
  </div>`;
  return { subject: `Refund processed for order ${order.reference}`, text, html };
}
