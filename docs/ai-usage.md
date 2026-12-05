# AI-assisted development

I used **Claude Code** (Anthropic) as a pair programmer throughout the task, inside one working session: it read the
brief, proposed a plan, wrote code, ran the application, tests and a browser, and fixed what it found. I made the
product and technology decisions, reviewed the design and the code, and checked the results.

## How AI supported each stage

| Stage | What the AI did | What I did |
|---|---|---|
| **Requirements analysis** | Read the PDF and listed the functional requirements, the business rules hidden in the data structures (optional prices per currency, coupon categories, `allowSellingWhenOutOfStock`, order counters), the architecture expectations, the deliverables, and the open questions (the initial customer/product data was not attached). | Decided on scope and asked for the analysis before any code was written. |
| **Planning and research** | Proposed a stack and an architecture (separate worker, transactional outbox, DB-driven expiry, idempotency keys), checked current package versions and their peer dependencies. | Rejected the first stack proposal (Fastify + Drizzle + pg-boss) and chose **NestJS + TypeORM + React**; the design was adapted (outbox relay into BullMQ). |
| **Implementation** | Wrote the migration, entities, services, worker, React app and seed data. | Reviewed the code and the decisions in [decisions.md](decisions.md). |
| **Verification** | Ran a scripted API smoke test, then drove the UI in a browser at desktop and mobile widths, and wrote 64 backend tests (unit + integration on real Postgres) and 11 frontend tests. | Checked the flows and the test scenarios. |
| **Finding and fixing issues** | Several real problems were found by running things rather than by reading code — see below. | Judged which fixes were right (e.g. pinning React Router 7 instead of a brand-new major). |

## Issues found during AI-assisted verification

- **Email worker could not reach the SMTP server**: nodemailer 10 resolves host names through DNS, which ignores the
  hosts file, so `localhost` timed out. Found when the worker logged retries; fixed by defaulting to `127.0.0.1`.
  Useful side effect: it showed the retry design working for real — the payment stayed `paid`, the worker was
  restarted, and the queued email was delivered on attempt 4.
- **BullMQ 6 made `ioredis` an optional peer dependency**: the worker failed at start-up; the dependency was added.
- **NestJS 12 is ESM-only**: Jest could not `require()` it. Fixed by running Jest with `--experimental-vm-modules`
  (Node ≥ 24.9), which is documented in the README.
- **Double click on the last item in stock**: while designing the idempotency tests we noticed that a concurrent
  duplicate request could fail with "out of stock" (taken by its own twin) instead of returning the same order. The
  order creation now returns the existing order for that Idempotency-Key on any failure.
- **Test isolation**: integration test files running in parallel deadlocked on the shared test database; they now
  run serially (`--runInBand`), and the global setup refuses to reset a database whose name does not end in `_test`.

## Representative prompts

The session was in Ukrainian; prompts are translated.

1. Requirements analysis, before any code:
   > "I've been sent a test task [PDF attached]. Create a project folder here: `…\Testing Tasks`. First write in the
   > chat what needs to be done, and then I'll tell you whether to implement it."

2. Choosing the stack after reviewing the AI's proposal:
   > "I want Node.js + NestJS + TypeORM, React on the frontend."

<!-- TODO before sending: add 1–3 more of your own prompts from the session (e.g. review requests or corrections),
     or a shared conversation link. Remove this comment. -->
