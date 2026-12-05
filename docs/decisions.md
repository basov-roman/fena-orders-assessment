# Technical decisions, business assumptions and limitations

## Key technical decisions

| Decision | Why | Alternatives considered |
|---|---|---|
| **One NestJS codebase, two processes** (API + worker) | The workloads differ: request/response vs. background and time-driven work. Separate processes scale and fail independently, while one codebase keeps a single domain model. Modules (`orders`, `notifications`, `outbox`, `products`, `customers`) are the seams for splitting into services later. | Microservices (unjustified at this size); one process doing both (a slow email provider or a crash would affect checkout). |
| **PostgreSQL** | Money and stock need transactions, row locks and constraints. Partial indexes keep the background queries cheap. | Document DB: weaker multi-row transactional guarantees for this use case. |
| **Invariants enforced in the database** | No overselling (`CHECK (in_stock >= 0 OR allow_selling_when_out_of_stock)`), at most one successful payment per order (partial unique index), at most one active refund, one email per order and type. Code bugs or races cannot break them. | App-level checks only: break under concurrency and with multiple instances. |
| **Conditional updates + row locks** for concurrency | `UPDATE … WHERE in_stock >= qty` sells the last item exactly once; payment, expiry and refund lock the order row (`FOR UPDATE`); background jobs use `SKIP LOCKED` so several workers share the work. Lock order is stable (sorted product ids) to avoid deadlocks. | Distributed locks (Redis): an extra failure mode for no gain. |
| **Transactional outbox → BullMQ** | The event (`order.paid`, `refund.requested`, …) is committed in the same transaction as the state change, so it is never lost and never published for a rolled-back change. The API does not depend on Redis at all: if the queue is down, payments still succeed and events wait in Postgres. BullMQ adds retries with exponential backoff, concurrency limits and a failed-jobs set. | Enqueue directly from the request (dual write: lost or phantom events); a Postgres-only job queue (fewer components, but a queue is the expected infrastructure piece and scales separately). |
| **Expiry by a periodic DB sweep**, not a delayed job per order | The deadline is stored on the order, so nothing is lost on restarts or if a job disappears; idempotent and safe with many workers; ≤ 5 s lag, plus the deadline is checked again at payment time. | One delayed BullMQ job per order: if the job is lost, the order never expires. |
| **Idempotency keys** on order creation and payments | A double click, a network retry or a duplicated message must not create two orders or charge twice. Concurrent duplicates are handled too (the loser returns the winner's order). | — |
| **Integer minor units, pure pricing function** | No floating-point money. `calculatePricing` is shared by the review (quote) and order creation, so the customer pays exactly what they reviewed. Prices, VAT rate and coupon are copied onto the order (snapshot). | — |
| **Server-computed `availableActions`** | Business rules (can it still be paid? refunded?) live in one place; the UI just renders them. | Duplicating the rules in React. |
| **TypeORM with hand-written SQL migrations** | Entities for normal CRUD, explicit SQL where the guarantees matter (constraints, partial indexes, set-based expiry). `synchronize` is off. | Auto-generated schema: hides the important constraints. |
| **React + TanStack Query, plain CSS** | Server state, caching and polling (order status updates from the worker) without a global store. Mobile-first CSS: tables become cards on small screens. | UI kit: not needed for the scope. |
| **Mailpit for email** | Emails are really sent over SMTP and readable in a local inbox, so the flow is demonstrable; `EMAIL_FAILURE_RATE` injects failures to show retries. | Logging the email to the console. |
| **Latest stable stack** (NestJS 12, TypeScript 6, BullMQ 6, React 19, Vite 8) | Current versions. NestJS 12 is ESM-only, so Jest runs with `--experimental-vm-modules` (needs Node ≥ 24.9). | — |

## Business assumptions

**Customer and currency**
- The email address identifies the customer (case-insensitive, spaces trimmed). There is no authentication (out of scope).
- Order currency = `customer.orderCurrency`; VAT = standard rate of `customer.deliveryCountry`. They are independent (a UK
  customer may pay in EUR), because the data allows it.
- A product without a price in the customer's currency cannot be ordered by that customer; a product without any
  price is shown as unavailable.

**Pricing and VAT**
- Prices exclude VAT. VAT standard rates: **GB 20 %**, **IE 23 %**, stored on the order.
- The discount applies before VAT (it reduces the taxable amount). It is calculated per eligible line and rounded
  half-up. VAT is calculated once on the order's net total, rounded half-up.
- No shipping costs (there is no data for them).

**Coupons**
- A coupon belongs to one customer; one coupon per order; codes are case-insensitive.
- `category: null` → whole order; otherwise only lines of that category, and the order must contain at least one.
- Coupons are **single-use**: reserved when the order is placed (so two parallel orders cannot use it), consumed on
  payment, released if the order expires, **not** returned on refund. This extends the data structure with
  `reservedByOrderId` and `usedAt`.

**Stock**
- Stock is reserved when the order is placed (for up to 10 minutes) and released on expiry. When
  `allowSellingWhenOutOfStock` is true, stock may go negative (negative = back-ordered units).
- At most 100 units of one product and 50 lines per order.

**Payment and expiry**
- A failed payment attempt does not cancel the order; the customer can retry until the window closes.
- The 10-minute window counts from order creation (not from the last attempt).
- `completedOrdersCount` +1 when an order is paid, −1 when it is fully refunded; `abandonedOrdersCount` +1 when an order
  expires. Failed attempts are not counted.

**Refunds**
- Only paid orders; full amount only; one active refund at a time.
- With no fulfilment module, a full refund is treated as cancelling the sale: the items go back to stock and a refund
  confirmation email is sent.
- If the provider fails permanently (after retries), the refund is marked failed and the order returns to `paid`, so a
  refund can be requested again.

**Order management**
- One interface serves both the customer and the back office (no roles): orders can be listed for all customers or
  filtered by email and payment status.

## Order and payment statuses

| Order status | Payment status | Meaning | Available actions |
|---|---|---|---|
| `pending_payment` | `pending` | Placed, waiting for payment | pay |
| `pending_payment` | `failed` | Last attempt failed, still within the window | pay |
| `confirmed` | `paid` | Paid; confirmation email queued | refund |
| `confirmed` | `refund_pending` | Refund being processed | — |
| `refunded` | `refunded` | Fully refunded | — |
| `cancelled` | `expired` | Not paid within 10 minutes | — |

## Known limitations

- **No authentication**: anyone who knows an email can list its orders. Order ids are UUIDs, but this must be fixed
  before production.
- **Payment is synchronous and client-driven** (the customer chooses the outcome). Real payments are asynchronous
  (redirect + webhook); the transaction that applies a result is written so it can be called from a webhook.
- **Email delivery is at-least-once**: if a worker crashes after the provider accepted an email but before it is marked
  sent, the email can be sent twice. A provider-side idempotency key would close this gap.
- Emails for different events go through the queue independently, so their order is not guaranteed (a delayed
  confirmation could arrive after a refund email).
- The outbox is polled every second (≤ 1 s extra latency, constant light DB load).
- VAT rates are constants (no reduced rates, exemptions or date-based changes).
- An Idempotency-Key is bound to the customer, not to a hash of the whole request body.
- A customer could hold stock with many unpaid orders for 10 minutes; a limit on open orders per customer would help.
- Offset pagination; no cursor pagination or search beyond email and status.
