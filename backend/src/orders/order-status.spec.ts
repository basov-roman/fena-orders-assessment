import { availableActions, PaymentStatus } from './order-status';

const now = new Date('2026-12-05T12:00:00Z');
const future = new Date('2026-12-05T12:05:00Z');
const past = new Date('2026-12-05T11:59:59Z');

describe('availableActions', () => {
  it.each<[PaymentStatus, Date, string[]]>([
    ['pending', future, ['pay']],
    ['failed', future, ['pay']], // a failed attempt can be retried within the window
    ['pending', past, []], // window closed even if the sweep has not run yet
    ['paid', past, ['refund']],
    ['refund_pending', future, []],
    ['refunded', past, []],
    ['expired', past, []],
  ])('%s with deadline %s -> %j', (paymentStatus, expiresAt, expected) => {
    expect(availableActions({ paymentStatus, expiresAt }, now)).toEqual(expected);
  });
});
