# B1.6.5 extension lifecycle review

Scope is the B1.6.6 isolated Backend review on [Draft PR 14](https://github.com/youngjudg/legal-platform/pull/14), from `fd1ac76b2222cdf84ddbbadfbae2290fdcabc5f7`. Product rules are owned by the [platform policy](PLATFORM-POLICIES.md#consultation-extension-lifecycle).

| Current condition | Event and guard | Result |
| --- | --- | --- |
| Active or ended consultation | New request inside the server-calculated window, with no pending or terminal request for this segment | Waiting, with a recorded response deadline |
| Too early, past cutoff or paid restart in the future | New or replacement request | Refused |
| Waiting | Lawyer signals availability within the response window | Review with the same response deadline and no hold or payment permission |
| Waiting or review | Final decision absent at the response deadline, with no capacity failure | Expired; one linked replacement is possible inside the original request window |
| Replacement | Response deadline expires | Expired; another replacement is refused |
| Review | Lawyer explicitly rejects | Rejected; no replacement |
| Review | Lawyer approves an available full interval | Held capacity and payable extension; payment deadline capped by the interval start |
| Review or reapproval | Selected interval unavailable or contested | Approval refused; failure code recorded; no replacement |
| Awaiting payment | Continuous interval interrupted by actual session end | Old hold released; one explicit reapproval of the same request is possible |
| Reapproval | Interval within the original restart horizon and available | One new hold; old hold retained in history; stale payment identifier refused |
| Awaiting payment | Payment deadline expires or hold becomes invalid | Settlement refused; expired capacity can be reused; no replacement |
| Awaiting payment | Qualification changes or another reservation conflicts | Settlement refused and safe reason retained |
| Awaiting payment | Simulation declined, or transaction aborted | Savepoint rolls back writes; failure history commits separately from the failed attempt; retry within existing guards |
| Awaiting payment | Valid payment for the current hold | Atomic receipt and application of the exact interval |
| Applied | Payment replay or receipt recovery | Same receipt; no new settlement |
| Applied | Paid restart scheduled, running, or ended | Server-derived session status; original timeline retained |
| Applied | Later eligible request in a new segment | New lifecycle; original restart horizon still applies |
| Any | Same request key | Original request returned; inconsistent inputs conflict |
| Any | Invalid central settings | New operations fail closed; existing results remain recoverable |
| Legacy | Missing response deadline | No inference that a lawyer timed out; no replacement |
| Legacy | Existing settled extension | Additive schema preserves receipt and historical identifiers |

## Review and limitations

- B1.6.1–B1.6.3 exact hold matching, tariff snapshot, expiry, and payable
  restart remain covered by PostgreSQL regressions.
- B1.6.4–B1.6.6 response cutoff, once-only replacement and reapproval,
  old-approval rejection, and failure history remain covered.
- Availability is intermediate by approved policy. An interrupted
  continuous hold can be reapproved at the shared end and cutoff instant.
  A payment cutoff strictly before actual end remains a payment timeout.
- Recovery derives elapsed deadlines from durable data. Historical rows
  without an observed attempt time are not assigned a synthetic audit time.
  A database outage can prevent the audit write itself. The safe error
  response/log is used while the store is unavailable. Authorization
  failures do not append events to another participant's history.
- Financial policies for rounding, refunds, penalties and payouts remain
  separate decisions. The isolated simulator fails closed where applicable.
- This is an implementer review. The independent security gate and a full
  ASVS assessment remain open.

## Persian copy for a future Frontend

| Safe code | Suggested message |
| --- | --- |
| capacity_unavailable, capacity_conflict | ظرفیت وکیل برای این بازه در دسترس نیست. |
| lawyer_response_timeout | مهلت تصمیم نهایی وکیل پایان یافت. |
| payment_timeout | مهلت پرداخت تمدید پایان یافت. |
| extension_hold_invalid, extension_hold_mismatch, extension_approval_changed | بازه تأییدشده برای این پرداخت معتبر نیست. |
| lawyer_unavailable | امکان ارائه خدمت توسط این وکیل در حال حاضر تأیید نشد. |
| lawyer_rejected | وکیل درخواست تمدید را رد کرد. |
| temporarily_unavailable | اختلال موقت رخ داد. اگر مهلت باقی است، دوباره تلاش کنید. |
| simulation_declined | پرداخت آزمایشی تأیید نشد. |
| internal_error | خطایی در پردازش درخواست رخ داد. |
