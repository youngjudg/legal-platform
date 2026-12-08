# B1.2 Isolated Backend Foundation

This prototype uses synthetic data. It has no production settings, provider integration,
real authentication messages, payment, document handling or connection to the public frontend.

## Reproduce locally

- Use Python 3.13.18 and install `requirements.lock` with `uv pip sync --require-hashes`.
- Start a disposable PostgreSQL 17.12 server bound to loopback. The tested Docker image is
  `postgres@sha256:1eff563f6c868b9b433566e9f3cf6e5c79fbd3b95bf70ec7277d376cdbfc50d7`.
  PostgreSQL 17 provides the required GiST extension with the locked Psycopg driver.
- Set `B12_DB_NAME`, `B12_DB_USER`, `B12_DB_PASSWORD` and `B12_DB_PORT` as needed.
  Use an ephemeral local password and a disposable database role that can create a test database
  and install the trusted `btree_gist` extension. Never use an existing database or credentials.
- Run `DJANGO_SETTINGS_MODULE=foundation.settings.development python manage.py migrate`.
- Run `DJANGO_SETTINGS_MODULE=foundation.settings.test python manage.py test`. The tests
  create and remove their own database and synthetic customer, lawyer and management accounts.
- For manual checks, run the development server on `127.0.0.1` with autoreload disabled.
  Each process has an ephemeral signing key. Restarting invalidates local sessions.

## Boundaries and threats

Identity currently owns users, roles and session endpoints. Scheduling owns reservation
ownership, assignment and time windows. Customers, lawyers and administration remain
logical policy boundaries inside the prototype. Consultations, payments, documents and audit
are reserved module boundaries and expose no routes or runtime implementation.

Customer queries are scoped by customer ID. Lawyer reads are scoped by allocation. The
management role gets no implicit data access. The API does not expose a means to change
roles. Cookie-authenticated mutations check CSRF. API errors use fixed codes and test
credentials are synthetic. Session expiry and deletion are exercised against the database.

Server time determines whether a start is in the future. PostgreSQL stores absolute
timestamps and the API projects the interval to Asia/Tehran. Reservation transactions lock
the lawyer row to serialize requests for the same lawyer. An exclusion constraint remains
authoritative for conflicting windows. An initial concurrency run confirmed that relying
on only the exclusion constraint could produce a deadlock instead of a controlled conflict.
The row lock is taken before the insert and the regression expects exactly one 201 and one 409.

The prototype does not provide operational MFA, authentication throttling, monitoring,
secret management, production transport policy, data retention rules or formal ASVS validation.
An independent Quality Gate and Security Gate are required before public release. ASVS Level 2
is an initial design target and additional controls are needed for administrative and judicial data.

The release allowlist excludes this directory. Branch-root GitHub Pages publishing may serve
these files directly if this branch is merged. Confirm publication isolation before any future
merge. No Pages setting was changed for this prototype.

## B1.2.1 quality and confidentiality

The Backend Quality Check runs separately on PR and branch push events. It uses
real PostgreSQL, exact Python, hash-verified Python packages and an immutable
PostgreSQL image. It checks migrations and tests against a freshly created DB.
It has contents-read permission and no publishing job. Frontend and Artifact
workflows remain independent.

Database contention and infrastructure failures are separate. The named
exclusion constraint returns 409. Known transient SQLSTATEs for deadlock,
serialization, lock and connection failures return 503 with a correlation ID
after the failed transaction is unwound. The server never retries the mutation.
Unexpected failures return a generic 500. A client must reconcile an ambiguous
result before repeating a mutation. Real driver contention is exercised using
two and six sessions; additional failure codes are covered by fault injection.

The application has one sanitizing log handler. It emits an allowlisted event
code, severity and server-generated correlation ID. It omits free-form messages,
request fields, database diagnostics, exception chains and tracebacks. Framework
diagnostics collapse to a generic event. API error bodies expose stable codes
and correlation IDs for infrastructure failures. Tests capture the configured
application sink and public response using synthetic markers. Reverse proxies,
database server logs, runner output, process managers and any future telemetry
pipeline are outside this handler and must be configured and verified separately
before exposure. No external logging service is configured.

The OpenAPI description is JSON in a YAML-compatible file. Contract tests check
real responses against its JSON Schemas. Dependency advisory scans cover known
advisories for installed Python packages only. They do not certify the image,
server, OS or application. The checked-in synthetic CI password is for the
disposable loopback database only. Branch-root Pages publication remains a
merge blocker for this Backend tree.

## B1.3 isolated identity and qualification

This stacked branch builds on B1.2.1 (ec6887a). Apply the additive identity and
qualification migrations with the same commands above. Synthetic customers and
lawyers register under /api/v1/demo/. Challenge issue and verification simulate
SMS locally. The issued test code is returned with no-store, expires after five
minutes, allows three attempts and is consumed atomically. No message is sent.
Password-based prototype sessions remain supported.

A synthetic management account needs the explicit review_qualification
permission to access /management/qualification/ and the corresponding API.
Applicant and reviewer decisions are recorded with actor, time, reason and
policy version. Pending, expired, suspended and revoked lawyers cannot receive
a new prototype reservation. Restricted assistant and financial access is
represented as an entitlement only. These services remain unimplemented.
Registration and renewal create local inquiry history for a reviewer.
Periodic inquiry and all external integrations remain disabled.

Badge evaluation uses the versioned policy.json and Persian calendar dates.
Management approval is explicit and eligibility is rechecked when displayed.
A policy mismatch fails closed. Documents are synthetic type flags only.
Development settings remain loopback-only. Public deployment and independent
Quality and Security Gates require separate approval.

## B1.3.1 policy reference

See [platform policies](../docs/PLATFORM-POLICIES.md) for identity and
qualification rules, and [quality and security](../docs/QUALITY-SECURITY.md)
for test and release gates. Qualification reviewers inspect the declared
snapshot in the restricted detail view before recording `verify_experience`.
Previous rows and awards are retained by the additive migration. Existing
awards are withheld until current verified evidence and a new badge decision.

## B1.4 capacity prototype

A lawyer manages their own absolute work windows using GET and POST
/api/v1/work-windows/ and DELETE /api/v1/work-windows/{identifier}/.
Window overlap is forbidden within the same mode. A customer posts to
/api/v1/capacity/holds/ with a UUID Idempotency-Key scoped to their account.
For scheduled mode provide offset-bearing ISO 8601 start and end. For
immediate mode provide duration_seconds. The server selects the immediate
start. The isolated duration input establishes no product default.

Hold creation requires B14_HOLD_TTL, a positive timedelta provided by
isolated settings. It is unset by default and the endpoint returns 503.
The hold cannot outlive its scheduled start or the end of its immediate
interval. Tests inject their own synthetic TTL. Confirmation through
/api/v1/capacity/holds/{identifier}/confirm/ requires the owner and rechecks
qualification. Repeat requests return the current claim without extending or
duplicating it. Reusing the key with a different payload conflicts. Expired
claims are retained for replay and freed under the lawyer lock when a
capacity operation observes expiry. No background worker is required.

The original direct synthetic reservation API preserves its previous
behavior for lawyers with no schedule history. After work windows are first
configured, it enforces scheduled windows, even after the last is withdrawn.
Both APIs share the PostgreSQL exclusion constraint and transaction lock.
No payment, cancellation, operational availability feed or external service
is provided. See openapi.yaml for the endpoint and response contract.

B1.4.1 adds authoritative booking mode to new reservations and to read
responses. GET /api/v1/capacity/holds/{identifier}/ recovers an owned claim
including effective expiry without mutating it. Migrated rows default to
unknown. Mode-dependent confirmation refuses unknown mode without attempting
to reconstruct it from timestamps or request fingerprints.

## B1.5 consultation sessions

The customer and assigned lawyer can recover the session using GET
/api/v1/consultations/{reservationId}/. A scheduled start requires explicit
lawyer readiness and the customer start command. Both modes require a
confirmed reservation of known mode, current qualification and an available
window for the full initial duration. The server clock governs the bounds
and sets the actual start and deadline. Participants can end the session.
The read response reflects natural expiry using the server clock. A later
state-changing command can record that expiry in the audit history.

Start always requires an authoritative initial payment decision. In B1.5 the
private payment boundary returns false and public calls fail closed. There
is no payment assertion in the request, fixture switch or alternative start
endpoint. Automated tests mock the private boundary only inside the test
process to cover the downstream lifecycle.

The extension API records the customer's request and the assigned lawyer's
availability and decision. It implements approved durations and deadlines
from the consultation policy. Approval creates only an expiring capacity
hold under the same scheduling transaction and exclusion constraint. It does
not extend the session or change its deadline. There is no apply or payment
endpoint. B1.6 must supply authoritative settlement and revalidate the hold
before any application of an extension. Audit events contain stable action
codes and timestamps. No message content is accepted.

## B1.5.1 session capacity and open policy decision

The reservation's stored slot is kept unchanged during the session. Session
events and timestamps record actual activity. A separate operational range
replaces the pre-start slot for overlap checks when present. PostgreSQL's
exclusion constraint covers that effective range across all live reservations
and holds. Early end shortens only the unused part of the session allocation.
An extension hold already granted keeps its original interval and expiry. It
never restarts the session or changes its deadline.

The additive migrations preserve the reservation slot as stored and reconstruct
shorter operational occupancy only for recorded early endings. For sessions
already started using B1.5, the original upper booking bound may have been
overwritten and cannot be recovered. Backfill is deliberately irreversible:
restoring obsolete capacity could overlap a reservation made after release.

Within the reserved window, a delayed start rechecks the full actual service
interval, qualification and authoritative payment. The existing Backend
boundary rejects starts at or after the booked upper bound. The historical
demo does not establish a definitive latest permissible start for Backend
reservations. Retain the current guard pending a product decision. B1.6
remains gated on resolution of that difference. No payment workflow exists.

## B1.6 initial-payment foundation

The prototype runs without any payment provider. It defaults to disabled and
tests enable it only against a disposable database. A server-owned quote must
already exist. The request supplies an explicitly simulated outcome and cannot
supply an amount, tariff or settlement identifier. Successful settlement and
the receipt are the same committed record, so replay recovers a single receipt.
A declined outcome creates no settlement. Session start checks that record and
revalidates eligibility, timing and full capacity independently.

The approved demo catalogue keys by demo lawyer and consultation type. The
Backend reservation lacks a verified mapping to that catalogue. No endpoint
issues quotes or applies extension payments. Both await an approved authoritative
tariff mapping and extension tariff. The test quote is synthetic evidence only.
No refund, cancellation, penalty, fee or lawyer payout policy is implemented.

## B1.6.1 tariff history and isolated extension settlement

A signed-in lawyer can list or append their own tariff versions at
/api/v1/tariffs/. A capacity hold with a consultation channel freezes the
lawyer's current tariff for the standard initial duration. Its quote is
returned before confirmation and remains recoverable after later tariff
changes. Legacy booking calls without a channel can still reserve synthetic
capacity. They receive no quote and are not payable unless they already have
a server-owned quote.

See the platform pricing policy for cost and approval rules. Settlement
rechecks ownership, qualification, hold and deadline under the lawyer lock.
A paid extension transfers the held interval to active capacity or records a
separate resumed interval for an ended session. The same transaction records
the receipt, session and extension state, and audit event. Receipt replays
return the original result. Legacy quotes retain their amount and receipts.
A missing initial duration blocks extension settlement. The simulator still
requires isolated settings and remains disabled by default.

## B1.6.3 fixed post-session restart

See [the platform policy](../docs/PLATFORM-POLICIES.md#consultation-extension-lifecycle).
The lawyer supplies `restartAt` when approving an ended session. The response
shows `startsAt`, `endsAt` and `amountToman`. After settlement, recovery reports
`resumesAt` and a scheduled state until that instant. An ended session's
history remains available through the existing event list. The additive
migration leaves historical approvals without a verified restart unchanged;
existing successful receipts remain recoverable.

## B1.6.7 monetary wire contract

OpenAPI document version 2.0.0 records the breaking money representation
change in this unpublished prototype. Prototype routes retain their `/api/v1/`
namespace. Clients must install the revised contract before using these routes.
Tariff input rejects legacy JSON numbers. All `amountToman` fields in tariff
history, capacity quotes, extension projections, initial and extension
settlements, and recovered receipts use exact strings. An unavailable extension
amount is null. The PostgreSQL representation and historical values are unchanged.
See the [Financial precision standard](../docs/QUALITY-SECURITY.md#financial-precision-standard).
