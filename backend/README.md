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
