# B1.9.1 isolated review

Based on Draft PR #16 at d62243a7461b021f371ef388c28d9a291871ff5d.
The representation module owns requests, dispatch rounds and decision events.
Existing identity, qualification, version references and optional internal
notices are reused. The synthetic tariff catalog is empty by default and
independent of consultation pricing. Presence records are per login session.

| Scope | Evidence and remaining work |
| --- | --- |
| Ownership and privacy | Owner projection and separately limited lawyer projections. Tests cover hidden identity, details and case number, and revocation after release. Expand negative tests for role changes and ownership. |
| Direct dispatch | One active round, exact server cutoff and owner withdrawal. Tests cover duration, withdrawal, reselection and replay. |
| Public dispatch | PostgreSQL request lock and partial unique constraint. Tests cover two connections accepting one round and release for conflict. Acceptance races with cancellation and increases still need dedicated coverage. |
| Financial precision | Integer calculation with explicit rejection of fractional results and overflow. Tests cover the 10–50 percent stages, consent and revocation. Synthetic matching scope has a single listed price. |
| Filters and presence | Eight controls, mutually exclusive price controls and session-backed service presence. Client UI, professional directory data validation and fairness across larger directories remain out of scope or unverified. |
| Private documents | Owner-controlled version reference only, with no transfer of document permissions. |
| Lifecycle | No contract, legal authority, payment or operational activity. The final expired round is shown as expired and further dispatch is blocked. |

Threats include impersonation, late or competing acceptance, leakage during
public offer discovery, inconsistent amount consent and stale permissions after
release. Use authenticated actor identity, locked transitions, immutable round
snapshots, bounded projections and authorized decision events. The review is
by the implementer. Independent security and complete ASVS remain open.

Before B1.9.2, confirm the fee proposal data and version contract, validity
and handling of revisions or withdrawal, and the legal effect of preliminary
agreement. Keep real tariff activation gated on current Iranian professional
rules and owner approval. Operational adoption and Artifact migration remain
NOT READY.
