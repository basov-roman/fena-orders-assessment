import { calculatePricing, divideRoundHalfUp, PricingLineInput } from './pricing';
import { STANDARD_VAT_RATE_BPS } from './vat';

const desk: PricingLineInput = {
  productId: 'desk',
  productName: 'Desk',
  category: 'furniture',
  unitPriceMinor: 24999,
  quantity: 1,
};
const headphones: PricingLineInput = {
  productId: 'headphones',
  productName: 'Headphones',
  category: 'electronics',
  unitPriceMinor: 19900,
  quantity: 2,
};
const notebook: PricingLineInput = {
  productId: 'notebook',
  productName: 'Notebook',
  category: null,
  unitPriceMinor: 1250,
  quantity: 3,
};

describe('calculatePricing', () => {
  it('charges UK VAT (20%) on the order net amount', () => {
    const result = calculatePricing([desk, notebook], STANDARD_VAT_RATE_BPS.GB);

    expect(result.subtotalMinor).toBe(24999 + 3750);
    expect(result.discountMinor).toBe(0);
    expect(result.vatMinor).toBe(5750); // 28749 * 0.2 = 5749.8 -> 5750
    expect(result.totalMinor).toBe(28749 + 5750);
  });

  it('charges Irish VAT (23%)', () => {
    const result = calculatePricing([headphones], STANDARD_VAT_RATE_BPS.IE);

    expect(result.netMinor).toBe(39800);
    expect(result.vatMinor).toBe(9154); // 39800 * 0.23 = 9154
    expect(result.totalMinor).toBe(48954);
  });

  it('applies a category coupon only to lines of that category, before VAT', () => {
    const result = calculatePricing([desk, headphones, notebook], STANDARD_VAT_RATE_BPS.GB, {
      code: 'FURNITURE20',
      discountPercentage: 20,
      category: 'furniture',
    });

    const [deskLine, headphonesLine, notebookLine] = result.lines;
    expect(deskLine.discountMinor).toBe(5000); // 24999 * 20% = 4999.8 -> 5000
    expect(deskLine.discountApplied).toBe(true);
    expect(headphonesLine.discountMinor).toBe(0);
    expect(notebookLine.discountMinor).toBe(0);
    expect(result.discountMinor).toBe(5000);
    expect(result.netMinor).toBe(result.subtotalMinor - 5000);
    expect(result.vatMinor).toBe(divideRoundHalfUp(result.netMinor * 2000, 10_000));
  });

  it('applies a coupon without a category to every line', () => {
    const result = calculatePricing([desk, notebook], STANDARD_VAT_RATE_BPS.GB, {
      code: 'WELCOME10',
      discountPercentage: 10,
      category: null,
    });

    expect(result.lines.map((l) => l.discountMinor)).toEqual([2500, 375]); // 2499.9 -> 2500, 375
    expect(result.discountMinor).toBe(2875);
  });

  it('supports fractional percentages without floating-point drift', () => {
    const result = calculatePricing(
      [{ ...headphones, unitPriceMinor: 999, quantity: 1 }],
      STANDARD_VAT_RATE_BPS.GB,
      { code: 'TECH12', discountPercentage: 12.5, category: 'electronics' },
    );

    expect(result.discountMinor).toBe(125); // 999 * 12.5% = 124.875 -> 125
    expect(result.netMinor).toBe(874);
    expect(result.vatMinor).toBe(175); // 174.8 -> 175
    expect(result.totalMinor).toBe(1049);
  });

  it('keeps totals consistent: total = subtotal - discount + VAT, all integers', () => {
    const result = calculatePricing([desk, headphones, notebook], STANDARD_VAT_RATE_BPS.IE, {
      code: 'X',
      discountPercentage: 33,
      category: null,
    });

    expect(result.totalMinor).toBe(result.subtotalMinor - result.discountMinor + result.vatMinor);
    for (const value of [result.subtotalMinor, result.discountMinor, result.vatMinor, result.totalMinor]) {
      expect(Number.isInteger(value)).toBe(true);
    }
  });

  it('rejects invalid quantities and prices', () => {
    expect(() => calculatePricing([{ ...desk, quantity: 0 }], 2000)).toThrow(RangeError);
    expect(() => calculatePricing([{ ...desk, quantity: 1.5 }], 2000)).toThrow(RangeError);
    expect(() => calculatePricing([{ ...desk, unitPriceMinor: -1 }], 2000)).toThrow(RangeError);
  });
});

describe('divideRoundHalfUp', () => {
  it.each([
    [5, 10, 1], // 0.5 -> 1
    [4, 10, 0], // 0.4 -> 0
    [15, 10, 2], // 1.5 -> 2
    [149, 100, 1],
    [150, 100, 2],
    [0, 7, 0],
  ])('%i / %i = %i', (numerator, denominator, expected) => {
    expect(divideRoundHalfUp(numerator, denominator)).toBe(expected);
  });
});
