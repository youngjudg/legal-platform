# Platform policies

This document owns product and architecture policy. Historical reviews record
the decision context. Configuration and tests implement these rules.

## Architecture and data boundaries

Use a modular monolith for the Backend. Identity owns accounts and sessions.
Qualification owns professional evidence and decisions. Scheduling enforces
eligibility and capacity at its transaction boundary. The Frontend presents
state and collects inputs. Its configuration and browser session do not
establish Backend identity, license validity, payment or booking authority.
Keep public static assets separate from Backend development and data.

The approved environment uses synthetic accounts and records. There is no
operational submission of legal documents, payment, SMS or external inquiry.
Scope any future activation to a separately approved decision.

## Qualification

- Preserve declared data separately from a reviewer's attestation. Initial
  qualification approval is distinct from review of the first license date,
  applicable internship dates and inactive periods, including explicit
  confirmation of an empty history. Keep the reviewer, time, reason, policy
  version and reviewed values in the restricted audit history. If the evidence
  changes or is incomplete, block badge eligibility pending review.
- A license is valid through its expiry date in Asia/Tehran. Expiry,
  suspension and revocation block new service reservations. Preserve the
  approved restricted access to assistant and financial history as
  entitlements. In the prototype, these services are unimplemented.
- Apply inactive periods to professional experience, including the lapse
  after the last valid date until validity is restored. The local renewal
  workflow restores service upon approval and does not backdate it from an
  applicant-provided renewal date. Merge overlaps when subtracting days.
- Keep registration and renewal inquiry semi-automatic and local in the
  prototype. Three-month periodic inquiry is disabled in both applications.
  Keep blocking inquiry results and initial inquiry requirements. Activation
  of periodic checks or an external provider requires separate approval.
- The blue tick requires five years of verified professional experience,
  counting up to 18 months of verified internship after deduction of inactive
  time, a master's or doctorate degree, at least 150 cases, a clean
  disciplinary record, a valid license and explicit management approval.
  Reassess eligibility on display. The case threshold may be overridden in
  tests. Automatic awards are disabled.

## Prototype identity

Password and synthetic OTP are separate prototype entry paths. The OTP path
simulates delivery in the local response and exercises expiration, attempt
limits, one-time consumption and CSRF. Neither path defines the production
authentication policy. Production authentication and any external identity
service remain separate decisions.

## Consultation start

- A consultation can start from its booked time until, but excluding, its
  server-side start deadline. The approved grace is ten minutes for immediate
  bookings and fifteen minutes for scheduled bookings.
- The Backend validates central settings and records the deadline using the
  configured grace at booking. Changes apply to new bookings so an expired
  booking cannot become eligible again. Missing or invalid settings block
  start. Historical bounds without trustworthy evidence remain unknown.
  Migration preserves the earlier legacy closing bound when it is shorter.
- The full session duration starts at the actual server timestamp. The
  transaction checks reservation validity, authoritative payment, lawyer
  qualification and license, and capacity for the entire actual interval.
  Existing reservations and holds remain protected.
- Unstarted sessions have no automatic financial outcome. Cancellation and
  refunds require separately approved policy.

## Consultation pricing

- Each lawyer sets their consultation tariff under platform rules. Record a
  version for every change. A quote fixes the applicable amount and version
  at booking, and the customer can inspect it before confirmation.
- Text, audio and video use the same tariff for the same lawyer and duration.
  The isolated Backend uses its own lawyer tariff history. Demo catalogue
  prices are not imported.
- Extension cost equals the initial consultation amount times the extension
  duration divided by the initial duration for that session. An unknown
  tariff basis or result requiring rounding cannot be settled until the
  missing evidence or policy is supplied.
- An extension requires lawyer approval, capacity hold, payment and final
  validation before it can change the session. The isolated simulation uses
  synthetic records only. Refunds, penalties, cancellation, commission,
  payout, and product tariff limits remain separate policy decisions.

## Consultation extension lifecycle

- Accept requests from five minutes before the scheduled end, inclusive,
  through the active session and immediately after its real end. The five
  minutes after manual or natural end have an exclusive upper bound.
- The assigned lawyer has five minutes from request creation to respond.
  Payment expires at the earlier of five minutes after approval and the
  start of the approved extension. Replays and failed payments cannot
  change these bounds.
- When a session ends before a continuous extension is paid, release the
  stale hold. The lawyer can reapprove the same request once for a fixed
  restart within thirty minutes of actual end. Hold the full new interval
  and calculate its payment cutoff from that approval and the new start.
  A replacement request must not bypass these limits.
- Show the approved interval and original-tariff amount before payment.
  Recheck qualification, hold, and capacity at settlement. Never move an
  approved interval automatically. Preserve history, receipts, and other
  customers' bookings. The resumed session is available only in the paid
  interval.
- The Backend validates these numeric values in
  `CONSULTATION_EXTENSION_POLICY`. Any additional financial disposition
  requires a separate decision.

### Replacement requests

- During the original request window, allow at most one replacement when
  the lawyer's deadline elapsed without a final decision. The replacement
  gets its own five-minute response clock and keeps the original session
  request window. Pending review, explicit rejection, payment timeout,
  insufficient capacity and successful settlement do not authorize a
  replacement. A subsequent eligible session segment has its own lifecycle.
- Retry transient failures through the same operation. Keep its identity,
  deadlines, and hold limits. If a continuous extension was interrupted by
  the end of the session, apply the existing once-only reapproval rule.

### Availability and failure history

- A lawyer's availability signal informs the customer. Only a final
  approval authorizes a capacity hold and payment. Availability keeps the
  original response deadline. At expiry without a final decision, apply
  the replacement rules above. An explicit rejection still bars replacement.
- Keep the current extension state separate from its historical failure
  reasons. Preserve older failures when a cutoff passes or a retry succeeds.
  Expose only safe codes and timestamps to authorized participants. A
  temporary step failure does not settle payment or finalize the extension.

## Private document admission

- Admit PDF up to 30 MiB, JPEG/JPG or PNG up to 15 MiB, and DOCX up to
  20 MiB. A batch contains at most ten files and 100 MiB of file content.
  One MiB is 1,048,576 bytes. Backend settings enforce these limits.
- Audio (MP3/M4A/WAV, 50 MiB) and video (MP4, 100 MiB) require separate
  activation. Reject executable files, scripts, standalone archives,
  macro-enabled Office, HTML, SVG, encrypted files and mismatched formats.
- Isolated testing uses synthetic documents. Operational ingestion, customer
  sharing and exceptional management access require separate authorization.

## Platform Neutrality Policy

Apply only client-selected filters and mandatory professional qualifications.
Disclose blue-badge priority in unpriced ordering, rotate equally ranked
lawyers and preserve selected price order for comparable scopes. No personalized
recommendation, hidden preference, paid placement or platform financial bias.
Public invitations allocate to the first valid committed acceptance without
badge or financial preference. Use authorized tariffs and pricing rules.

## Representation request policy

Direct selection permits one active invitation for 24 hours. Before acceptance
the client may withdraw it. After rejection, expiry or withdrawal the client
may select again. Acceptance permits review only.

Public dispatch requires consent to the comparable service scope and the
versioned tariff. A round lasts 30 minutes and rejects acceptance at expiry.
Allow up to five increments of 10% of the original tariff, up to 50% total,
over at most six dispatches. Require individual consent or explicitly capped
revocable advance consent. Stop increases on selection and require client
action to re-dispatch after release. Preserve the base and policy version.
Unsupported amounts or missing pricing fail closed. No actual tariff or charge
is authorized.

The eight client controls are lowest price, highest price, blue badge,
online, judicial district, province, gender and onsite availability. Price
extremes are mutually exclusive. Presence is service-specific and uses
current server sessions and a configurable heartbeat timeout.

Before selection, expose only subject, type, stage, jurisdiction, scope,
offered amount and whether a deadline was declared. After selection expose
only necessary conflict information to the selected qualified lawyer.
Conflict is manual. Conflict or insufficient information stops further
disclosure. Document sharing requires a separately approved policy.
A client-declared deadline is unverified. These workflows establish no
contract, representation, official case, or financial obligation.
