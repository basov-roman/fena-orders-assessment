# Architecture

## Production architecture (proposed)

```mermaid
flowchart LR
  Browser["Browser<br/>React SPA"]
  CDN["CDN<br/>static web app"]
  LB["Load balancer / API gateway<br/>TLS, rate limiting"]

  subgraph APIs["Orders API — NestJS, N stateless instances"]
    API["REST: catalogue, checkout,<br/>payments, refunds, order mgmt"]
  end

  subgraph Workers["Worker — NestJS, M instances, no HTTP"]
    Relay["Outbox relay"]
    Sweep["Expiry sweep<br/>(every 5 s)"]
    Mail["Notifications consumer"]
    Ref["Refunds consumer"]
  end

  PG[("PostgreSQL<br/>primary + replica")]
  MQ[["Message queue<br/>Redis + BullMQ<br/>(or SQS / RabbitMQ)"]]
  PSP["Payment provider<br/>payments, refunds, webhooks"]
  ESP["Email provider<br/>SES / SendGrid"]
  OBS["Logs, metrics, traces, alerts"]

  Browser -->|static assets| CDN
  Browser -->|HTTPS /api| LB --> API
  API -->|"state change + outbox event<br/>in ONE transaction"| PG
  Relay -->|"poll unpublished events<br/>FOR UPDATE SKIP LOCKED"| PG
  Relay -->|publish, jobId = event id| MQ
  MQ --> Mail
  MQ --> Ref
  Mail -->|send| ESP
  Mail -->|delivery status| PG
  Ref -->|"refund (idempotency key)"| PSP
  Ref -->|result| PG
  Sweep -->|expire overdue unpaid orders| PG
  PSP -.->|"payment result webhook<br/>(production only)"| LB
  APIs -.-> OBS
  Workers -.-> OBS
```

### Components and responsibilities

| Component | Responsibility | Scales on |
|---|---|---|
| **Web app** (React) | Catalogue, cart, checkout review, order list/details, payment/refund actions. Renders the actions the API says are available. | CDN |
| **Orders API** (NestJS) | Validates and prices orders, reserves stock and coupons, records payments, accepts refund requests, serves order data. Stateless; talks only to Postgres. | Request rate / latency |
| **Worker** (NestJS, same codebase, `worker.ts`) | Everything that must not happen inside a request: expiring unpaid orders, relaying outbox events to the queue, sending emails, processing refunds with the provider. | Queue depth |
| **PostgreSQL** | Source of truth: orders, items, payment attempts, refunds, notifications, outbox. Row locks, conditional updates and constraints enforce the money/stock invariants. | Vertical + read replica |
| **Message queue** (Redis + BullMQ) | Durable delivery of jobs to consumers, with retries, exponential backoff, concurrency limits and a failed-jobs set (dead letters). | — |
| **Payment / email providers** | External. Simulated locally (see below). | — |

## Key flows

### Payment → confirmation email (email can never slow down or undo a payment)

```mermaid
sequenceDiagram
  participant C as Customer
  participant API as Orders API
  participant DB as PostgreSQL
  participant W as Worker
  participant Q as Queue (BullMQ)
  participant E as Email provider

  C->>API: POST /orders/:id/payments (Idempotency-Key)
  API->>DB: BEGIN, lock order row (FOR UPDATE)
  API->>DB: insert payment_attempt, order → confirmed/paid,<br/>coupon → used, completedOrdersCount+1,<br/>insert outbox_event "order.paid", COMMIT
  API-->>C: 201 paid (response does not wait for email)
  loop every 1 s
    W->>DB: select unpublished outbox events (SKIP LOCKED)
    W->>Q: add job (jobId = event id) and mark event published
  end
  Q->>W: order.paid job
  W->>DB: notification row (unique per order+type),<br/>skip if already sent
  W->>E: send confirmation
  alt provider error
    W-->>Q: throw → retry in 2 s, 4 s, 8 s … (6 attempts)
    Note over W,DB: after the last attempt the notification is marked "failed"<br/>and can be re-sent from the order page / API
  else sent
    W->>DB: notification → sent
  end
```

### Expiry (independent of the browser)

The worker runs `UPDATE … WHERE payment_status IN ('pending','failed') AND expires_at <= now()` over rows selected with
`FOR UPDATE SKIP LOCKED`, then releases the reserved stock and coupons and increments `abandonedOrdersCount`, in one
transaction. Because all state is in Postgres, a restart loses nothing: the next sweep picks up whatever is overdue.
The payment endpoint also checks the deadline under the row lock, so a late payment is rejected even if the sweep has
not run yet, and a payment and the sweep can never both "win".

### Refund

`POST /orders/:id/refund` → order `refund_pending` + `refund.requested` event (one transaction, `202 Accepted`).
The worker calls the provider **outside** any DB transaction (with the refund id as idempotency key), then applies the
result: order `refunded`, stock returned, `completedOrdersCount − 1`, refund email. If the provider keeps failing, the
queue retries with backoff; after the last attempt the refund is marked failed and the order returns to `paid`.

## What is implemented, simulated, or needed for production

| Area | In this repository | Before production |
|---|---|---|
| API and worker as separate processes | **Implemented** (`main.ts`, `worker.ts`) | Containerise, run ≥ 2 replicas of each, autoscale API on latency and worker on queue depth |
| PostgreSQL schema, migrations, constraints | **Implemented** (Docker) | Managed Postgres with HA, backups/PITR, PgBouncer; migrations as a pipeline step |
| Transactional outbox + relay | **Implemented** | Clean-up job for old published events; at high volume CDC (e.g. Debezium) instead of polling |
| Queue, retries, backoff, dead letters | **Implemented** with Redis + BullMQ (Docker, AOF on) | Managed Redis with persistence, or SQS/RabbitMQ; Bull Board / alerts on failed jobs |
| Order expiry | **Implemented** (sweep in worker, 5 s interval) | Same; alert on expiry lag |
| Email | **Simulated**: real SMTP to Mailpit (local inbox at :8025), optional fault injection | SES/SendGrid behind the same `EmailSender` interface, bounce/complaint handling, provider idempotency |
| Payments | **Simulated**: the client chooses success/failure | PSP hosted checkout + **signed webhooks** feeding the same payment transaction; reconciliation job |
| Refunds | **Simulated** provider (latency, configurable failure rate) | PSP refund API + refund webhooks |
| Authentication / authorisation | Not implemented (out of scope) | Customer auth, staff roles for order management, audit log |
| Observability | Nest logs | Structured logs with correlation ids, metrics (orders, outbox lag, queue depth, failed jobs), tracing, alerts |

## Production readiness — additional steps

1. **Security:** authentication and authorisation (customers see only their orders; staff roles), rate limiting on the
   gateway, security headers, secrets in a secrets manager, dependency and container scanning, PII handling (GDPR:
   retention, no PII in logs).
2. **Payments for real:** PSP integration with webhooks (signature verification, idempotent by PSP event id),
   payment/refund reconciliation, 3-D Secure flows, invoice numbering for VAT.
3. **Operations:** CI/CD (type-check, unit + integration tests with service containers, image build, smoke test),
   zero-downtime migrations, readiness/liveness probes for the worker as well as the API, graceful shutdown (already
   enabled), dashboards and alerts for outbox lag, failed jobs and expiry lag.
4. **Data:** VAT rates from configuration with effective dates; outbox and job retention policies; read replica for
   order listing; cursor pagination for large lists.
5. **Capacity:** load-test checkout with contention on popular products; consider a per-customer limit on unpaid
   orders so stock cannot be held hostage.
