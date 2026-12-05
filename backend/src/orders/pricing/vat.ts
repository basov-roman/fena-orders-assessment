import type { DeliveryCountry } from '../../common/domain';

/**
 * Standard VAT rates in basis points (1 bp = 0.01%), by delivery country.
 *  - GB: 20% (HMRC standard rate)
 *  - IE: 23% (Revenue standard rate)
 *
 * The rate is copied onto every order, so a future change only affects new orders.
 * In production rates would come from configuration or a tax service with effective dates.
 */
export const STANDARD_VAT_RATE_BPS: Record<DeliveryCountry, number> = {
  GB: 2000,
  IE: 2300,
};

export function vatRateFor(country: DeliveryCountry): number {
  return STANDARD_VAT_RATE_BPS[country];
}
