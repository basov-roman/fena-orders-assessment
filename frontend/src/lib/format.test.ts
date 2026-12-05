import { describe, expect, it } from 'vitest';
import type { Product } from '../api/types';
import { formatMoney, formatPercent, stockLabel } from './format';

const product = (overrides: Partial<Product>): Product => ({
  id: 'p',
  name: 'P',
  shortDescription: '',
  inStock: 10,
  allowSellingWhenOutOfStock: false,
  category: null,
  priceList: { gbpMinor: 100 },
  ...overrides,
});

describe('formatMoney', () => {
  it('formats minor units in the order currency', () => {
    expect(formatMoney(24999, 'GBP')).toBe('£249.99');
    expect(formatMoney(104900, 'EUR')).toBe('€1,049.00');
  });
});

describe('formatPercent', () => {
  it('formats basis points', () => {
    expect(formatPercent(2300)).toBe('23%');
    expect(formatPercent(1250)).toBe('12.5%');
  });
});

describe('stockLabel', () => {
  it.each([
    [product({ inStock: 10 }), '10 in stock', true],
    [product({ inStock: 2 }), 'Only 2 left', true],
    [product({ inStock: 0 }), 'Out of stock', false],
    [product({ inStock: 0, allowSellingWhenOutOfStock: true }), 'Made to order', true],
    [product({ inStock: -3, allowSellingWhenOutOfStock: true }), 'Made to order', true],
  ])('%#: %s', (p, text, orderable) => {
    expect(stockLabel(p)).toMatchObject({ text, orderable });
  });
});
