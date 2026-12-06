# Temporal integrity and recovery

Technical readiness (LOADING → READY or FAILED) is separate from recovery
trust (UNVERIFIED → VERIFIED or UNCERTAIN). Uncertainty blocks operations in
the session facade and disables the fieldset. A validated prior receipt may
still be viewed. Quota errors and access failures surface a fixed status
without recording raw exceptions or session contents.

The existing session key and replay opcodes stay in place. The version-2
envelope gains a temporal phase and an observed wall clock. New records use
the existing dirty marker, so the earlier reader skips these records instead
of restoring them as active. Old clean records can be replayed for read-only
display if identity, policy fingerprint and commands validate. Old dirty
records remain unreadable as before. No alternative storage is used.

A successful pagehide checkpoint permits a normal refresh if timestamps still
agree. An open checkpoint means handoff was interrupted. Startup fences the
previous durable checkpoint before flushing staged playback, and reports
failure even if initial rendering succeeds. Before a state-changing command,
a pending checkpoint must be written synchronously. Success is reported only
after the new event and watermark are persisted together. A torn transition,
including either payment path, remains fenced. Pending and open checkpoints
can show the last verified receipt but cannot authorize another transaction.
Payload history and current state continue to use the established replay model.

The old permissive outage expectations in the tests now assert rejection
instead of permitting writes with no durable checkpoint. History, receipt
and payment assertions remain. Successful browser refresh and cashless demo
flows are still exercised. Release output remains 33 files and the Manifest.

This design cannot establish server time or recover missing bytes after a
complete loss of browser storage. A failed or interrupted handoff can require
a read-only view after refresh, even if the storage error later clears.
An older reader will not resume a new record; it cannot display the new
read-only receipt. A reliable production system needs a server-side durable
event ledger, authoritative time, ownership enforcement and payment idempotency.

For isolated rollback, apply the branch commits in reverse before testing
the original HTML, scripts, checksums and test wiring as a unit. The deployed
site and Pages configuration are outside this operation.
