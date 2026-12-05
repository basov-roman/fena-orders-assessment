import { createContext, useContext, useMemo, type ReactNode } from 'react';
import type { Currency } from '../api/types';
import { usePersistentState } from '../lib/storage';

export const MAX_QUANTITY = 100;

export interface CartLine {
  productId: string;
  quantity: number;
}

interface ShopState {
  lines: CartLine[];
  itemCount: number;
  add(productId: string, quantity: number): void;
  setQuantity(productId: string, quantity: number): void;
  remove(productId: string): void;
  clear(): void;
  /** Currency used to display catalogue prices before the customer is known. */
  displayCurrency: Currency;
  setDisplayCurrency(currency: Currency): void;
  /** Last email used at checkout; pre-fills checkout and the orders filter. */
  email: string;
  setEmail(email: string): void;
}

const ShopContext = createContext<ShopState | null>(null);

const clamp = (quantity: number) => Math.max(1, Math.min(MAX_QUANTITY, Math.floor(quantity) || 1));

export function ShopProvider({ children }: { children: ReactNode }) {
  const [lines, setLines] = usePersistentState<CartLine[]>('fena.cart', []);
  const [displayCurrency, setDisplayCurrency] = usePersistentState<Currency>('fena.currency', 'GBP');
  const [email, setEmail] = usePersistentState<string>('fena.email', '');

  const value = useMemo<ShopState>(
    () => ({
      lines,
      itemCount: lines.reduce((sum, line) => sum + line.quantity, 0),
      add: (productId, quantity) =>
        setLines((current) => {
          const existing = current.find((l) => l.productId === productId);
          if (!existing) return [...current, { productId, quantity: clamp(quantity) }];
          return current.map((l) => (l.productId === productId ? { ...l, quantity: clamp(l.quantity + quantity) } : l));
        }),
      setQuantity: (productId, quantity) =>
        setLines((current) => current.map((l) => (l.productId === productId ? { ...l, quantity: clamp(quantity) } : l))),
      remove: (productId) => setLines((current) => current.filter((l) => l.productId !== productId)),
      clear: () => setLines([]),
      displayCurrency,
      setDisplayCurrency,
      email,
      setEmail,
    }),
    [lines, setLines, displayCurrency, setDisplayCurrency, email, setEmail],
  );

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop(): ShopState {
  const context = useContext(ShopContext);
  if (!context) throw new Error('useShop must be used inside <ShopProvider>');
  return context;
}
