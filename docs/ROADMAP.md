# Roadmap

Track development, acceptance, merge and publication separately. Follow
[platform policies](PLATFORM-POLICIES.md) and [quality and security](QUALITY-SECURITY.md).

| Work | Evidence | Status and dependency |
|---|---|---|
| Containment | PR #9, `bcca343c9db47afde082d9be8bff2f5470458b21` | Draft. Conditional acceptance. Preserve the pinned emergency fixture and obtain authorization for any release. |
| Backend foundation B1.2.1 | PR #10, `ec6887ab49ba70bc9b9b6420e23fe61222c35722` | Accepted for isolated development, Draft, unmerged. |
| B1.3.1 | PR #11, implementation commit builds on `75f3fef26cb62a7a4308ec434f2e00018f80a759` | Stacked Draft on PR #10. Use the PR head and same-SHA checks for the current review. No merge or release authorization. |
| V4.4.3.2 | Live Pages source `main:/` at baseline `0ecabb4ae38844d06d5ab323f5de1279fa02abd5` | NOT READY. Keep artifact-only publication and Backend isolation under separate authorization. PR #8 remains open with unresolved findings. |
| B1.4 | [Draft PR #12](https://github.com/youngjudg/legal-platform/pull/12), implementation SHA 25a11b21febd488dc4553a078a316bc49803aa03, stacked on PR #11 at 9455daa777db5510a9c911f357c6fd91ec268302 | Isolated implementation submitted for Draft review. Use the PR head and same-SHA checks for acceptance. Hold TTL, cancellation and penalties await product decisions. |
| B1.4.1 | Draft PR #12, accepted isolated base 587375334faac54715294337d96bb15fe326c19d | Stored reservation mode and concurrent confirmation verified. Old rows remain unknown. No merge or release authorization. |
| B1.5 | [Draft PR #13](https://github.com/youngjudg/legal-platform/pull/13), stacked on B1.4.1 | Draft review. Initial start fails closed pending a trusted payment source. Extension approval can hold capacity, with application disabled. |
| B1.5.1 | Draft PR #13 based on 5183a5e41782ece234bd26ac8a865b92e8f76e1f | Separate booking and operational capacity. Use same-head CI evidence. Latest permissible start remains a policy decision. |
| B1.5.2 | Draft PR #13 based on 52a009db6b03d0e5830c33ac1cfdf74a7a8abe9d | Approved start deadlines implemented. Consult the current PR head for evidence. |
| B1.6 / B1.6.1 / B1.6.2 / B1.6.3 / B1.6.4 / B1.6.5 / B1.6.6 | [Draft PR #14](https://github.com/youngjudg/legal-platform/pull/14), B1.6.2 regression base da10d962edecac7493226a8540011dd85fc92787 | Isolated tariff versioning and simulated settlement. B1.6.2 guards the exact approved extension hold. B1.6.3 adds a server-timed request cutoff and explicit post-end intervals. B1.6.4 adds the bounded request, payment and reapproval lifecycle. B1.6.5 adds one replacement after a response timeout. B1.6.6 adds durable failure history and closes availability policy. Independent Security Gate remains open. See the [lifecycle matrix](EXTENSION-LIFECYCLE-REVIEW.md) for remaining acceptance evidence and interpretation questions. Rounding and operational financial policies await approval. |
| B1.6 isolated acceptance | [Draft PR #14](https://github.com/youngjudg/legal-platform/pull/14), reviewed at `2bb48e2899fd9f90795b621b6475e6af7669570a` | REJECTED. The API accepts and settles amounts beyond the exact integer range of browser JavaScript. An end-to-end lossless money contract must preserve the amount shown before confirmation. PostgreSQL disconnect-before-commit recovery passed in isolation. |
| Financial Policy Design | Separate future stage | Rounding, refunds, cancellation, penalties, commission, payout and commercial tariff limits remain open. |
| B1.6.7 | [Draft PR #14](https://github.com/youngjudg/legal-platform/pull/14), based on `8440d86095baeba2ba26cda345a492c1f0f8dcec` | Exact monetary wire contract and JavaScript consumer regression. Assess isolated acceptance using same-head CI. Operational readiness remains NOT READY. |
| B1.7 | [Draft PR #15](https://github.com/youngjudg/legal-platform/pull/15), branch `feature/b1.7-private-documents`, based on `310a2a901cfe6b0c8271537b9a886f2c059ca032` | Synthetic storage, quarantined uploads and version access. See the [isolated review](PRIVATE-DOCUMENTS-REVIEW.md). Operational readiness and publication migration remain NOT READY. |
| B1.8 | [Draft PR #16](https://github.com/youngjudg/legal-platform/pull/16), branch `feature/b1.8-secure-messaging` from `43e829e4975f5b8723a246d3021a29ce3877d5da` | B1.8.2 adds rollback/replay, payment-expiry and browser consumer evidence. Acceptance evidence and remaining coverage gaps are tracked in the [review](COMMUNICATIONS-REVIEW.md). |

Open decisions include production authentication, external services and gated
publication. An approved policy change must be recorded before implementation.

B1.9.1 proceeds on the independent representation branch from B1.8.2.
Draft PR #17 includes B1.9.1.1 pagination and contract changes and B1.9.1.2 targeted evidence. Isolated acceptance remains REJECTED. See the [representation review](REPRESENTATION-REVIEW.md) for scope and open
acceptance criteria. B1.9.2 awaits separate authorization.
