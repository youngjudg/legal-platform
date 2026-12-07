# Conservative recovery and rollback compatibility

Technical readiness does not authorize recovery. Every existing browser
record is read-only after reload, even with a clean checkpoint and a later
wall clock. A fully failed write creates no evidence distinguishing an expired
hold from an unexpired hold. A validated receipt and its identifiers can be
displayed, but the live capacity hold is discarded and mutations are rejected.
Fresh consultations still work in the same document. Browser writes retain
the existing v2 format and key. The temporal envelope writer is not enabled
in the browser. No migration or additional storage is introduced.

| Recovered state | Read-only display |
| --- | --- |
| Draft or payment pending | Last committed selection or invoice |
| Paid or scheduled | Reservation, receipt and tracking code |
| Active or ended | Receipt and last recorded state |
| Extension approval, payment or capacity | Recorded information only, no usable capacity |
| Expired or reviewed | Committed history only |

Structural replay uses the existing local state machine without performing new
storage writes or transactions. Unknown versions are kept opaque. Logout
and owner rules still apply. The previous fully loaded writer can overwrite
the shared key and can still act in its own document. SRI and a compatible
reader cannot revoke it. Do not activate the new storage format without a
separate cutover that establishes exclusive compatibility. A separate namespace
could protect stored bytes, but requires approval and does not prevent the
old document from running an independent demo transaction.

## Rollback target

Minimum candidate: 72ecbd011e3c152b8fecbf36d6ac0447a0ca4b9a.
Package SHA-256: ab2b8183d5e4f581801ef59f52b8fcc04bcd1b1906567315efc72cbfca188f64.
Manifest SHA-256: 48d6fa59f9d71c31bacac0f41de0f78b55ec465d6ab6100732bf2da01c5d3336.
The HTML opts into a read-only session facade. The current published main is
an incompatible rollback target and cannot be selected in this exercise.
The bridge is for isolated verification only.

## Permanent quality gates

- Temporal Integrity: no restored data can authorize a time-sensitive action.
- Persistence Integrity: pending is written before operation; success requires
  a durable result. Failed persistence leaves the workflow closed.
- Payment Idempotency and Transaction Integrity: no transition or payment may
  be repeated through replay, and the previous receipt cannot be silently replaced.
- Data Compatibility and State Integrity: validate identity and structure, retain
  readable verified history, and preserve opaque records without operating them.
- Rollback Readiness: verify package identity and state, data and transaction
  compatibility in addition to the Git tree.

Browser journey regressions keep payment retry, extension retry, expiry and
rating in the same document. Refresh expectations instead assert the original
receipt, immutable storage and denied transactions. This is the approved demo
limitation. Operational use requires server-authoritative time, ownership,
capacity, an atomic state ledger and payment idempotency.
