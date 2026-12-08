# B1.8 isolated messaging review

A consultation session owns one conversation. Its reservation determines
the participants and consultation context. Existing scheduling locks serialize
message allocation, acknowledgements and session transitions. Messages use
a server sequence and timestamp, and repeat operations reuse the original
record when the payload matches. Recovery pages by sequence. Acknowledgements
are explicit recipient actions. JSON text is inert in the API, and a future
consumer must use text-only rendering.

Notices are content-free rows committed in the same transaction as their
source operation, with a unique recipient/event key. There is no external
dispatch or asynchronous outbox worker. A stable cursor retrieves committed
notices after reconnection. Attachments reference an existing structurally
valid synthetic-cleared B1.7 version. Both participants need existing access.
The API grants no new access, and B1.7 rechecks permission on download.

The prototype is disabled by default. Pending decisions include commercial
message length and count, edit/delete, retention, historical access and
contact after service, blocking, abuse reports and disputes, off-platform
agreements, contact details, exceptional management access, recording and
calling technology, and external notices. Voice/video remain out of scope.
Operational encryption, independent security review and ASVS remain open.

An owner-only private document notice is written when an upload is quarantined.

## B1.8.1 verification matrix

| B1.8 requirement | Evidence and scope |
| --- | --- |
| Authorized conversation and sender | Existing API tests cover role, unrelated actors, qualification, expired session and sender spoofing. Added inactive account coverage. |
| Message integrity and replay | Existing tests cover operation conflicts, two PostgreSQL connections, sequence, acknowledgement and rollback. HTTP reconnect is exercised as a fresh read of durable state. |
| Notice privacy, order and rollback | Existing message transaction rollback and owner isolation. Added concurrent document/payment producers, repeat publication, and single-item cursor paging. Exhaustive interleavings among all producers and a real connection loss during COMMIT remain open. |
| Deadline reconciliation | Reader and bounded-memory maintenance command use authoritative server time, one lawyer lock and stable keys. Covers natural session expiry, response expiry and payment expiry. Independent scheduling is deliberately inactive. |
| Attachments | Existing grant, revoked grant and B1.7 access regressions. |
| Controls against resource exhaustion | Per-conversation and per-account send budgets, body precheck and bounded pages. Per-account counting is serialized and indexed. Limits are synthetic. Request concurrency and aggregate memory budgets depend on deployment controls. |
| Safe content | API returns plain text and notices omit the body. A browser consumer and prospective infrastructure logging tests remain open. |
| Migration | Additive sender/time index. CI runs clean PostgreSQL migrations and existing data compatibility tests. |

Example isolated execution uses the Django command
`python manage.py reconcile_communication_expiry` with messaging enabled in
the isolated settings. No background service is installed. Re-running after
partial completion rechecks persisted deadlines; notice keys prevent duplicates.
A scan currently revisits expired extension records. Indexed due-work queues,
distributed ingress budgets and production load testing remain future
infrastructure work.

## B1.8.2 acceptance evidence

| Area | Evidence and limitations |
| --- | --- |
| Isolated acceptance | Real PostgreSQL backend termination after pending message and notice writes exercises rollback and recovery. Synthetic response failure after commit leaves one durable message and notice; replay returns the same sequence and acknowledged state. |
| Notice sources | Reservation claim and confirmation, session and extension events, initial settlement, extension application, deadline reconciliation, message send and document quarantine. Tests exercise document/payment producer ordering, reconciliation/read contention and the extension payment boundary on separate connections. Exhaustive cross-source scheduling interleavings remain open. |
| Frontend integration | Chromium tests inert text rendering with Persian, line breaks and synthetic attachment labels. It is an isolated consumer fixture fed JSON. B1.7 API tests separately cover document authorization and revocation. |
| Operational infrastructure | Deployment needs distributed request and concurrency budgets, bounded queues, memory and DB telemetry, and sustained load tests. The local memory check measures Python allocations around one response. It excludes process RSS, concurrent requests and PostgreSQL memory. Actual loss of the database COMMIT acknowledgement remains untested. |
| Independent security | Implementer review. Independent Security Gate and applicable ASVS evidence remain open. |
| Product/legal policy | Existing unresolved retention, moderation, data access, recording and external-notice policies remain pending. |

The browser fixture and Backend remain outside the public Artifact.
