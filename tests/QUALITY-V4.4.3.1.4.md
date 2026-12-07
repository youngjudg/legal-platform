# Controlled demo containment

The public consultation entry is informational. It has no operational page
script, booking form, payment route, writer or consultation timer. Receipt
projection validates the demo customer session and stored history, then
replays into a disposable model with read-only storage. Unauthenticated
guest receipts are deliberately withheld because ownership is unverified.
The model is never attached to the page as a live session. Ownership and
expiry are checked on page lifecycle events and while visible. This polling
is solely for receipt visibility and writes no data.

The directly addressable legacy backup keeps its historical markup and script
inside an inert template. It links to the contained page. It is still excluded
from release artifacts. Other historic files remain in the repository. The
Allowlist remains unchanged (33 payload files and the Manifest). The active
consultation document pins its dependencies with SRI. The historical branch
workflows run on a loopback-only server from the immutable approved baseline,
not on the contained page or the public site.

The page shows historical paid data for viewing only. It adds no refund,
cancellation, resumption, retention, or deletion policy. A cold/updated load
cannot run the old journey. An already-running legacy document can still
run its JavaScript. No change to cache or CDN policy is made. Back/Forward
are exercised and a persisted pageshow event checks the revalidation handler.
A real BFCache hit depends on the browser and must not be inferred solely
from the synthetic event. PR #8 remains rejected, and its findings stay open.

A rollout must not use the historical operational main as a data-compatible
runtime rollback. Restore the verified contained code and SRI together, or
prepare and independently qualify a receipt-only rollback target. Check old
and new readers, ownership and logout, preservation of bytes and transaction
denial. Keep independent Quality and Security Gates. The existing functional,
regression, configuration, release, resource, session, temporal, persistence,
idempotency, data/state/transaction and rollback controls remain applicable.

## Containment corrections

The contained document has no former operational startup timeout. Receipt
projection is cached in memory by raw record, customer, owner scope and
configuration fingerprint. Ownership and expiry are checked on every read
cycle before the cached projection can be used. The DOM changes only when the
rendered receipt or visibility changes. The test checks a 320-event history,
delayed JavaScript errors, expiry, an unavailable receipt dependency and
the absence of operational controls and storage writes.

The emergency document in `tests/consultation-emergency-fixture.html` is an
excluded, script-free fallback rehearsed only inside the Artifact test server's
browser context. It temporarily withholds receipt viewing and leaves records
untouched. It requires separate approval before use in a public release.
