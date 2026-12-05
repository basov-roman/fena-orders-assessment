# Fena — Orders module

Full-stack assessment: the **Orders module** of an e-commerce application. Customers browse products, review an order
with discounts and VAT, place it, simulate successful or failed payments, receive a confirmation email and request
full refunds. Unpaid orders expire automatically after 10 minutes, without relying on the browser.

**Stack:** Node.js 24 · NestJS 12 · TypeORM · PostgreSQL · Redis + BullMQ · React 19 + TanStack Query · Vite · Jest/Vitest.

| Document | Contents |
|---|---|
| [docs/architecture.md](docs/architecture.md) | Production architecture diagram, components, flows, what is implemented / simulated / needed for production, production readiness |
| [docs/decisions.md](docs/decisions.md) | Technical decisions and why, business assumptions, status model, known limitations |
| [docs/ai-usage.md](docs/ai-usage.md) | How AI was used, with examples |

## Run it locally

**Prerequisites:** Node.js **24.9+** (see `.nvmrc`) and Docker (Docker Desktop on Windows/macOS).

```bash
npm install
npm run setup   # starts Postgres, Redis and Mailpit in Docker, runs migrations, loads the seed data
npm run dev     # starts the API (:3000), the background worker and the web app (:5173)
```

| What | URL |
|---|---|
| Web app | http://localhost:5173 |
| API + Swagger docs | http://localhost:3000/api · http://localhost:3000/api/docs |
| Email inbox (Mailpit) | http://localhost:8025 |

Other commands: `npm test` (all tests; Docker must be running), `npm run db:seed -- --reset` (wipe orders and reload
the demo data), `npm run infra:down` (stop containers), `npm run build` + `npm run start:api -w backend` /
`npm run start:worker -w backend` (production build).

Configuration is optional: every setting has a default that matches `docker-compose.yml`. To change one, copy
`backend/.env.example` to `backend/.env`. Host ports 5433 (Postgres) and 6380 (Redis) are used to avoid clashing with
local installations.

### Initial data

`backend/src/database/seed/data/*.json` use exactly the structures from the brief (6.1, 6.2) and include edge cases.
To load other data in the same format: `npm run db:seed -- --customers path/customers.json --products path/products.json`.

| Customer | Delivery / currency | Coupons |
|---|---|---|
| alice@example.com | UK · GBP | `WELCOME10` (10 %, all), `FURNITURE20` (20 %, furniture), `SUMMER15` (expired) |
| liam@example.com | Ireland · EUR | `ELECTRO15` (15 %, electronics), `LOYAL5` (5 %, all) |
| emma@example.com | UK · **EUR** | — |
| sean@example.com | Ireland · **GBP** | `HALFPRICE` (expired) |
| noah@example.com | UK · GBP | `TECH12` (12.5 %, electronics) |

Products include one item left in stock (Walnut Bookshelf), sold-out (Mechanical Keyboard), made-to-order products
that can be sold without stock (Sofa, Gift Wrapping), a GBP-only product (HD Webcam), an EUR-only product (Smart
Kettle) and one without a price (Smart Speaker).

## Things to try

| Scenario | How |
|---|---|
| Discount + VAT | Cart: desk + notebook, email `alice@example.com`, coupon `FURNITURE20` → only the desk is discounted, VAT 20 %. With `liam@example.com` the same cart is priced in EUR with 23 % VAT. |
| Failed then successful payment | On the order page, *Simulate failed payment*, then *Simulate successful payment*. The confirmation email appears in Mailpit and as "Sent" in the order's activity. |
| Automatic expiry | Place an order and leave it. After 10 minutes the worker expires it (even with the browser closed) and the stock comes back. For a quicker demo set `ORDER_PAYMENT_TTL_SECONDS=60` in `backend/.env`. |
| Email failures don't affect payments | Set `EMAIL_FAILURE_RATE=0.7` (or stop the Mailpit container), pay an order: it is `paid` immediately, the email shows "Retrying (attempt n)" and is delivered once sending works. After all retries it shows "Failed" with a *Re-send* button. |
| Refund | On a paid order, *Request full refund* → "Refund in progress" → "Refunded" a moment later (the worker calls the simulated provider). `REFUND_FAILURE_RATE` simulates provider errors. |
| Last item in stock | Two browsers (or two customers) ordering the Walnut Bookshelf: only one order succeeds. |

## Tests

```bash
npm run infra:up       # the integration tests use a separate database, fena_orders_test
npm test               # backend (Jest: unit + integration) and frontend (Vitest)
```

The tests focus on the rules that are easy to break and expensive to get wrong, and run against **real Postgres**,
because the guarantees (row locks, conditional updates, constraints) live there. External providers are replaced by
fakes.

- **Pricing** (unit): VAT per country, category/whole-order coupons, rounding, fractional percentages, totals consistency.
- **Checkout** (integration): every validation rule (unknown customer, currency, stock, coupon expired/foreign/not
  applicable…), stock and coupon reservation, back-orders, **5 customers racing for the last item → exactly one
  order**, idempotent order creation including concurrent duplicates, listing and filters.
- **Payments and expiry**: failed → retry → paid, counters and coupon consumption, outbox event instead of inline
  email, double payment rejected, **concurrent payments → exactly one success**, late payment rejected, the sweep
  expires only overdue unpaid orders and releases stock/coupons once, idempotent re-runs, payment racing the sweep.
- **Refunds, emails, outbox**: async refund lifecycle and idempotency, provider failure and give-up path, email sent
  once with order details, **email failure leaves the order paid** and succeeds on retry, dead-letter re-send, outbox
  relay routing and behaviour when the queue is down.
- **Frontend**: formatting, stock labels, order breakdown rendering, status-polling rules.

## Project structure

```
backend/
  src/main.ts                 API entry point (HTTP)
  src/worker.ts               worker entry point (queues + scheduled jobs, no HTTP)
  src/orders/                 checkout, pricing, payments, refunds, expiry, queries, controller
  src/notifications/          email sending, templates, delivery records
  src/outbox/                 transactional outbox (write side)
  src/worker/                 outbox relay, queue processors, polling loops
  src/products/, customers/   existing modules' entities (+ stock reservation helpers)
  src/database/               TypeORM config, migration, seed
  test/                       integration tests
frontend/src/                 pages (shop, checkout, orders, order details), components, API client
docs/                         architecture, decisions, AI usage
```
