const formatters = new Map<string, Intl.NumberFormat>();

/** 24999, 'GBP' -> "£249.99" */
export function formatMoney(minor: number, currency: string): string {
  let formatter = formatters.get(currency);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-GB', { style: 'currency', currency });
    formatters.set(currency, formatter);
  }
  return formatter.format(minor / 100);
}

/** 2000 -> "20%", 1250 -> "12.5%" */
export function formatBps(bps: number): string {
  return `${bps / 100}%`;
}
