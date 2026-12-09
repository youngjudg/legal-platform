# Quality and security

This document owns gate and evidence requirements.

- Record the head SHA, comparison base, tested environment and CI run links.
  Preserve valid regression tests. Distinguish isolated tests, automated checks
  and independent review. Capture red and green evidence for regression fixes
  where feasible. Disclose untested cases and limitations.
- Quality Gate covers relevant Frontend and Artifact workflows and independent
  Backend runs on real PostgreSQL, including clean migrations, API contracts,
  concurrent transactions and applicable upgrade checks. Verify hash-locked
  dependencies and release contents. Existing feature-specific notes under
  `tests/QUALITY-*.md` retain their historical scope.
- Security Gate is independent of Quality Gate. Keep the Platform Security
  Check aligned with OWASP ASVS Level 2 as the initial target. Assess identity,
  authorization, confidentiality and integrity across application and
  infrastructure. Management access and judicial records require additional
  controls. Keep findings open until supported by verification.
- Log stable codes, severity and correlation IDs. Keep raw exceptions,
  credentials, request data and court records out of application logs and
  public responses. Review database, proxy and runner output separately.
- Allowlist and validate the public Artifact. Exclude governance, development
  and Backend files. Current branch-root Pages can serve repository files
  directly and needs separate release authorization and isolation checks.
  A green isolated workflow does not authorize publication.

## Payment outage recovery before operational release

- A complete database outage can prevent writing the failure record to that
  database. Use independently durable operational monitoring with safe codes
  and correlation IDs. Keep transaction and receipt data private.
- Exercise disconnect before commit and loss of the acknowledgement around
  commit. After reconnection reconcile by the authoritative stored transaction
  and receipt, distinguishing committed, absent and unresolved results.
  Verify that recovery and retries cannot duplicate a receipt or extension.
- Keep the independent Quality Gate, Security Gate and applicable ASVS
  assessment open until there is evidence from the intended infrastructure.

## Financial precision standard

- All financial modules must preserve the exact amount across input, display,
  requests, calculation, storage, and recovery. The pre-confirmation amount,
  authoritative settlement and receipt must agree.
- Transfer monetary amounts as canonical decimal strings in APIs. The current
  unit is the whole toman. Clients must keep exact strings or use integer
  arithmetic such as BigInt. Floating-point conversion and implicit rounding
  or truncation are forbidden.
- Calculate amounts on the Backend from authoritative records. Explicitly
  validate storage bounds and reject unsupported values. Use exact intermediate
  arithmetic, validate the final value before writing, and fail closed if an
  unapplied financial policy such as rounding is needed. A storage bound is
  independent of commercial tariff limits.
- Cover boundary values and consumer deserialization in automated tests.

## Document Security Standard

- Private by default. Require an authenticated active participant, ownership
  or a role-appropriate explicit version grant, and a valid validation and
  security state on every download. Revocation affects later downloads.
  Management has no default content access. No public links or storage routes.
- Validate structure under bounded input, expansion and parser limits.
  Treat names, extensions and declared types as untrusted. Quarantine before
  security clearance. Require real malware inspection and encryption in
  transit and at rest for operational use. Synthetic clearance is isolated.
- Use opaque identifiers, exact sizes and cryptographic fingerprints. Preserve
  versions and access/grant audit events. Require attachment-only responses
  and keep names and bytes out of application logs and errors.
- Check artifact exclusions, access matrices, malformed content, concurrency,
  resource limits and failure recovery. Preserve independent release and
  security gates and the ASVS assessment.

## Communication Security Standard

- Keep conversations private by default. Authenticate and revalidate account,
  role, service participation and lifecycle on every conversation operation.
  Management has no default content access. Derive sender and time on the server.
- Preserve immutable message history and ordering. Use transactional writes and
  idempotency keys, and distinguish recorded, received and read states.
- Render user content as plain text in consumers. Enforce bounded input, rate
  and paging. Keep message bodies and attachment data out of notices and logs.
  Apply the Document Security Standard independently at attachment download.
- Require operational encryption in transit and at rest, abuse controls,
  independent Quality and Security Gates and applicable ASVS evidence before
  operational release.

## Legal Service Lifecycle Standard

Each service instance has a unique identifier and an explicit lifecycle.
Each transition defines its source, destination, authorized actor, prerequisites,
effects, audit event and failure outcomes. The Backend validates identity,
ownership, authority and qualification and records authoritative server time.
Unknown or invalid states block dependent operations.

Request submission, acceptance for review, a proposal, preliminary agreement,
valid contract, payment, internal case creation and service commencement have
distinct effects. Payment alone establishes no representation relationship.
An internal case provides no evidence of an official filing or authority to act.

Version terms, scope, fees and contracts. Bind consent to the exact version.
Changes affecting either party require an authorized transition and preserve
prior versions and confirmations. Concurrency and replay controls prevent
duplicate commitments, contracts and payments. Recover an uncertain result
from durable records before treating it as successful.

Preserve action history on closing. Retention and deletion have their own
policies. Apply this standard to consultation, representation, pleading and
future services alongside Temporal Integrity, Financial Precision, Document
Security and Communication Security. Keep independent Quality and Security
Gates, Platform Security Check and applicable OWASP ASVS verification.
