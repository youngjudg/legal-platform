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
