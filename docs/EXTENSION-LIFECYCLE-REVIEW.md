# B1.6.5 extension lifecycle review

Scope is isolated Backend development on [Draft PR 14](https://github.com/youngjudg/legal-platform/pull/14), from `0303fbc7e62a29590e4911f828b141e43b447ad0`. Product rules are owned by the [platform policy](PLATFORM-POLICIES.md#consultation-extension-lifecycle).

| Current condition | Event and guard | Result |
| --- | --- | --- |
| Active or ended consultation | New request inside the server-calculated window, with no pending or terminal request for this segment | Waiting, with a recorded response deadline |
| Too early, past cutoff or paid restart in the future | New or replacement request | Refused |
| Waiting | Lawyer signals availability within the response window | Review with the same response deadline |
| Waiting or review | Final decision absent at the response deadline, with no capacity failure | Expired; one linked replacement is possible inside the original request window |
| Replacement | Response deadline expires | Expired; another replacement is refused |
| Review | Lawyer explicitly rejects | Rejected; no replacement |
| Review | Lawyer approves an available full interval | Held capacity and payable extension; payment deadline capped by the interval start |
| Review or reapproval | Selected interval unavailable or contested | Approval refused; failure code recorded; no replacement |
| Awaiting payment | Continuous interval interrupted by actual session end | Old hold released; one explicit reapproval of the same request is possible |
| Reapproval | Interval within the original restart horizon and available | One new hold; old hold retained in history; stale payment identifier refused |
| Awaiting payment | Payment deadline expires or hold becomes invalid | Settlement refused; expired capacity can be reused; no replacement |
| Awaiting payment | Qualification changes or another reservation conflicts | Settlement refused |
| Awaiting payment | Simulation declined, or transaction aborted | No successful receipt or extension; retry within existing guards |
| Awaiting payment | Valid payment for the current hold | Atomic receipt and application of the exact interval |
| Applied | Payment replay or receipt recovery | Same receipt; no new settlement |
| Applied | Paid restart scheduled, running, or ended | Server-derived session status; original timeline retained |
| Applied | Later eligible request in a new segment | New lifecycle; original restart horizon still applies |
| Any | Same request key | Original request returned; inconsistent inputs conflict |
| Any | Invalid central settings | New operations fail closed; existing results remain recoverable |
| Legacy | Missing response deadline | No inference that a lawyer timed out; no replacement |
| Legacy | Existing settled extension | Additive schema preserves receipt and historical identifiers |

## Limits and open decisions

- An availability signal is treated as an intermediate step. Confirm whether
  it should count as a response that bars replacement when the final
  decision never arrives.
- An interrupted continuous hold is eligible for reapproval at the shared
  end and cutoff instant. A payment cutoff strictly before actual end
  remains a payment timeout.
- Capacity errors at approval are recorded. Capacity loss discovered
  during settlement is reported to that caller with the transaction
  rolled back, so the latest reason in recovery may still be the later
  payment timeout.
- This is an implementer review. The independent security gate and a full
  ASVS assessment remain open.
