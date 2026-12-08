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

Known gaps for isolated acceptance include notice delivery for expiries
discovered only on reads, deployment-level request budgets across
conversations, and the complete negative and Red–Green test matrix. Also,
PostgreSQL sequence IDs are allocated before commit. For notices written by
unrelated transactions, a higher ID can become visible first. Advancing
the cursor can then skip a later-committed lower ID. This is a notice
recovery blocker. The implementation review does not certify operational security.
