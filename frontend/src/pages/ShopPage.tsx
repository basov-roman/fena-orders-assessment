import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router';
import { api } from '../api/client';
import type { Currency, Product } from '../api/types';
import { useShop } from '../cart/CartContext';
import { Badge, ErrorBanner, Loading, QuantityInput } from '../components/ui';
import { formatMoney, priceIn, stockLabel } from '../lib/format';

export function ShopPage() {
  const products = useQuery({ queryKey: ['products'], queryFn: api.products });
  const { displayCurrency, setDisplayCurrency, itemCount } = useShop();

  return (
    <section>
      <div className="page-head">
        <h1>Products</h1>
        <CurrencySwitch value={displayCurrency} onChange={setDisplayCurrency} />
      </div>
      <p className="muted">
        Prices exclude VAT. VAT for your delivery country (UK 20%, Ireland 23%) and your order currency are applied
        at checkout.
      </p>

      {products.isLoading && <Loading />}
      <ErrorBanner error={products.error} />

      <div className="product-grid">
        {products.data?.map((product) => (
          <ProductCard key={product.id} product={product} currency={displayCurrency} />
        ))}
      </div>

      {itemCount > 0 && (
        <div className="sticky-cta">
          <Link className="button button--primary" to="/checkout">
            Go to checkout ({itemCount} {itemCount === 1 ? 'item' : 'items'})
          </Link>
        </div>
      )}
    </section>
  );
}

function CurrencySwitch({ value, onChange }: { value: Currency; onChange: (c: Currency) => void }) {
  return (
    <div className="segmented" role="radiogroup" aria-label="Display prices in">
      {(['GBP', 'EUR'] as const).map((currency) => (
        <button
          key={currency}
          type="button"
          role="radio"
          aria-checked={value === currency}
          className={value === currency ? 'active' : ''}
          onClick={() => onChange(currency)}
        >
          {currency}
        </button>
      ))}
    </div>
  );
}

function ProductCard({ product, currency }: { product: Product; currency: Currency }) {
  const { add } = useShop();
  const [quantity, setQuantity] = useState(1);
  const [added, setAdded] = useState(false);
  const price = priceIn(product, currency);
  const stock = stockLabel(product);
  const noPriceAtAll = product.priceList.gbpMinor === undefined && product.priceList.eurMinor === undefined;
  const canAdd = stock.orderable && !noPriceAtAll;

  return (
    <article className="card product">
      <div className="product__tags">
        {product.category && <Badge>{product.category}</Badge>}
        <Badge tone={stock.tone}>{stock.text}</Badge>
      </div>
      <h2 className="product__name">{product.name}</h2>
      <p className="product__desc">{product.shortDescription}</p>
      <p className="product__price">
        {price !== undefined ? (
          <>
            {formatMoney(price, currency)} <small className="muted">excl. VAT</small>
          </>
        ) : (
          <span className="muted">{noPriceAtAll ? 'Price not available yet' : `Not sold in ${currency}`}</span>
        )}
      </p>
      <div className="product__actions">
        <QuantityInput label={`Quantity of ${product.name}`} value={quantity} onChange={setQuantity} />
        <button
          type="button"
          className="button button--primary"
          disabled={!canAdd}
          onClick={() => {
            add(product.id, quantity);
            setAdded(true);
            setTimeout(() => setAdded(false), 1500);
          }}
        >
          {added ? 'Added ✓' : 'Add to cart'}
        </button>
      </div>
    </article>
  );
}
