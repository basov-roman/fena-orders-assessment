import type { ProductCategory } from '../../common/domain';

/**
 * Pure order pricing. All amounts are integers in minor units (pence/cents); no floating-point money.
 *
 * Rules (documented assumptions):
 *  1. Line subtotal = unit price (ex VAT) × quantity.
 *  2. A coupon discount is applied per eligible line and rounded half-up to the minor unit.
 *     A coupon with a category applies only to lines of that category; a coupon without one applies to all lines.
 *  3. VAT is charged on the discounted amount (discounts reduce the taxable value),
 *     calculated once on the order net total and rounded half-up.
 *  4. Total payable = net + VAT.
 */

export interface PricingLineInput {
  productId: string;
  productName: string;
  category: ProductCategory | null;
  unitPriceMinor: number;
  quantity: number;
}

export interface PricingCoupon {
  code: string;
  discountPercentage: number;
  category: ProductCategory | null;
}

export interface PricedLine extends PricingLineInput {
  subtotalMinor: number;
  discountMinor: number;
  netMinor: number;
  discountApplied: boolean;
}

export interface PricingResult {
  lines: PricedLine[];
  subtotalMinor: number;
  discountMinor: number;
  netMinor: number;
  vatRateBps: number;
  vatMinor: number;
  totalMinor: number;
}

/** Integer division rounded half-up, for non-negative operands. */
export function divideRoundHalfUp(numerator: number, denominator: number): number {
  if (numerator < 0 || denominator <= 0) {
    throw new RangeError('divideRoundHalfUp expects numerator >= 0 and denominator > 0');
  }
  return Math.floor((2 * numerator + denominator) / (2 * denominator));
}

/** 12.5% -> 1250 bp. Percentages are stored with two decimals, so this is exact. */
export function percentageToBps(percentage: number): number {
  return Math.round(percentage * 100);
}

export function couponAppliesTo(coupon: PricingCoupon, category: ProductCategory | null): boolean {
  return coupon.category === null || coupon.category === category;
}

export function calculatePricing(
  lines: PricingLineInput[],
  vatRateBps: number,
  coupon: PricingCoupon | null = null,
): PricingResult {
  const discountBps = coupon ? percentageToBps(coupon.discountPercentage) : 0;

  const pricedLines = lines.map((line): PricedLine => {
    if (!Number.isInteger(line.unitPriceMinor) || line.unitPriceMinor < 0) {
      throw new RangeError(`Invalid unit price for ${line.productId}`);
    }
    if (!Number.isInteger(line.quantity) || line.quantity <= 0) {
      throw new RangeError(`Invalid quantity for ${line.productId}`);
    }
    const subtotalMinor = line.unitPriceMinor * line.quantity;
    const discountApplied = coupon !== null && couponAppliesTo(coupon, line.category);
    const discountMinor = discountApplied ? divideRoundHalfUp(subtotalMinor * discountBps, 10_000) : 0;
    return {
      ...line,
      subtotalMinor,
      discountMinor,
      netMinor: subtotalMinor - discountMinor,
      discountApplied,
    };
  });

  const subtotalMinor = sum(pricedLines.map((l) => l.subtotalMinor));
  const discountMinor = sum(pricedLines.map((l) => l.discountMinor));
  const netMinor = subtotalMinor - discountMinor;
  const vatMinor = divideRoundHalfUp(netMinor * vatRateBps, 10_000);

  return {
    lines: pricedLines,
    subtotalMinor,
    discountMinor,
    netMinor,
    vatRateBps,
    vatMinor,
    totalMinor: netMinor + vatMinor,
  };
}

function sum(values: number[]): number {
  return values.reduce((acc, value) => acc + value, 0);
}
