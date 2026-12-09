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

## B1.9.1.1 evidence

| Requirement | Evidence or open coverage |
| --- | --- |
| Opportunity eligibility and pagination | PostgreSQL applies qualification, state, deadline and customer filters before the page limit. Cursor is bound to the lawyer and ordered by deadline and round ID. The 104-row regression is red on the previous SHA and green on the revised code. Qualification is rechecked on later pages. Changes between pages follow live eligibility and do not provide a snapshot. |
| Neutrality and filters | Tests cover all eight controls, sample combined filters, badge priority and the first result changing over 32 daily seeds. This demonstrates rotation for the fixture. It does not establish uniform exposure in production. Comparable synthetic scope has one tariff, so distinct-price ordering lacks evidence. |
| Presence | Existing service isolation and session expiry remain covered. Logout, heartbeat expiry, service toggles and changes while accepting still need dedicated cases. |
| Concurrent commands | Two accepting lawyers and acceptance versus withdrawal use distinct transactions. An expired acceptance racing a new priced round is covered. Consent withdrawal, qualification and access release races require dedicated tests. |
| Pricing and consent | Prior ladder, ceiling, consent and revocation tests remain. Additional malformed settings, stale quote and fault scenarios remain open. |
| Permissions and private data | Existing fixture covers minimized public previews and release after conflict. Actor spoofing, wrong round IDs, unrelated actors and revoked qualification are covered. Cross-owner document and log redaction coverage remains open. |
| API contract | Request and response schemas are recorded for all routes. Actual response validation covers owner and lawyer detail, directory, pricing, dispatch and opportunities. Remaining route and error validation is open. |

Isolated acceptance remains open pending the test gaps above. Review is by
the implementer. Integration still requires client cursor handling and
verified directory data. Operational readiness and publication remain
NOT READY. The independent Security Gate and applicable ASVS evidence remain
open. Fee proposal validity, revisions, withdrawal and legal effect are
decisions for B1.9.2.

## B1.9.1.2 targeted acceptance matrix

| Requirement | Evidence | Remaining limitation |
| --- | --- | --- |
| A. Neutrality | The 104-request regression remains. A synthetic 24-lawyer sample across 180 daily seeds checks exposure in three groups of eight. Comparable row fixtures verify ascending and descending exact monetary ordering, ties, unknown prices and blue precedence. | The three directory rank groups are test slices. Production directory still returns a single response and its synthetic scope has one price. Distinct-price and multi-page directory API evidence and a badge-vs-first-acceptance race are incomplete. |
| B. Presence | Tests cover service switches, heartbeat expiry, logout, suspended license, inactive user and races against acceptance. A future heartbeat and ineligible accounts are denied. | These are isolated server sessions and settings. |
| C. Transaction races | PostgreSQL tests check consent revocation, duplicate increase commands, qualification and presence invalidation, and release concurrent with a read. A notice failure rolls the invitation back and a retry/replay writes one notice. | Content legitimately delivered before release can remain on the device. Lost commit acknowledgement is untested here. |
| D. Confidentiality | Tests cover cross-owner links/downloads, selected and released lawyers, management, safe error responses and application log formatting with synthetic markers. | Infrastructure and proxy log handling need independent operational evidence. |
| E. API | Real error examples are validated for each route. Prior success validation remains. | Full status matrix remains open, including resource-budget and transient infrastructure responses. |
| F–G. Acceptance | This review documents isolated gaps, integration needs, operational work and independent gates. | Isolated acceptance remains REJECTED while required API, directory and neutrality evidence is incomplete. Review is by the implementer. |
| H. B1.9.2 | Owner decisions include proposal structure, versioning, validity, revision, withdrawal, acceptance and rejection, preliminary legal effect and relation to direct/public selection. | Iranian professional and financial rules still require review before real tariffs or legal commitments. |
