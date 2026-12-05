import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router';
import { ApiError } from './api/client';
import { ShopProvider, useShop } from './cart/CartContext';
import { CheckoutPage } from './pages/CheckoutPage';
import { OrderDetailsPage } from './pages/OrderDetailsPage';
import { OrdersPage } from './pages/OrdersPage';
import { ShopPage } from './pages/ShopPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5_000,
      // Do not retry business errors (4xx); retry network/5xx a couple of times.
      retry: (failureCount, error) =>
        failureCount < 2 && !(error instanceof ApiError && error.status >= 400 && error.status < 500),
    },
  },
});

function Header() {
  const { itemCount } = useShop();
  return (
    <header className="header">
      <div className="header__inner">
        <Link to="/" className="brand">
          Fena<span>Shop</span>
        </Link>
        <nav className="nav">
          <NavLink to="/" end>
            Shop
          </NavLink>
          <NavLink to="/checkout">
            Cart{itemCount > 0 && <span className="nav__count">{itemCount}</span>}
          </NavLink>
          <NavLink to="/orders">Orders</NavLink>
        </nav>
      </div>
    </header>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ShopProvider>
        <BrowserRouter>
          <Header />
          <main className="container">
            <Routes>
              <Route path="/" element={<ShopPage />} />
              <Route path="/checkout" element={<CheckoutPage />} />
              <Route path="/orders" element={<OrdersPage />} />
              <Route path="/orders/:id" element={<OrderDetailsPage />} />
              <Route
                path="*"
                element={
                  <p>
                    Page not found. <Link to="/">Go to the shop</Link>
                  </p>
                }
              />
            </Routes>
          </main>
        </BrowserRouter>
      </ShopProvider>
    </QueryClientProvider>
  );
}
