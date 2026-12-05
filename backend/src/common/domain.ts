/** Values shared by the existing Customers/Products modules and the Orders module. */

export const CURRENCIES = ['GBP', 'EUR'] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

export const PRODUCT_CATEGORIES = ['furniture', 'electronics'] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

/** Countries the Orders module can currently deliver to. Customers may hold other values in the future. */
export const SUPPORTED_DELIVERY_COUNTRIES = ['GB', 'IE'] as const;
export type DeliveryCountry = (typeof SUPPORTED_DELIVERY_COUNTRIES)[number];

export function isSupportedDeliveryCountry(value: string): value is DeliveryCountry {
  return (SUPPORTED_DELIVERY_COUNTRIES as readonly string[]).includes(value);
}

export function isSupportedCurrency(value: string): value is CurrencyCode {
  return (CURRENCIES as readonly string[]).includes(value);
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}
