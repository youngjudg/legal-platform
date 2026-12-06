# V4.4.3.1 — Isolated release verification

`pages-release.yml` runs the existing source checks and packaged Artifact
checks in parallel. Verification requires both to succeed. The Artifact job
runs the two-build conformance test, creates one deterministic USTAR
`artifact.tar`, serves its verified extraction under `/legal-platform/` for
Chromium, checks the package again and uploads it. The verify job checks the
Actions artifact metadata and downloads the same immutable object by ID.
It compares the archive and manifest hashes with outputs from the testing job.
For a PR the artifact API uses the PR head while the payload uses the tested
merge commit. The run ID binds these two identities. A partial rerun that
reuses a previous attempt's artifact fails the attempt-specific name check.
A full rerun produces a new candidate and repeats all gates.

The validator reads regular members in exact allowlist order, reconstructs the
canonical archive and compares its bytes before writing any file. It checks
each member against the selected commit and validates the manifest independently.
The credential pattern check is a supplemental guard. It cannot prove the
absence of every kind of confidential information. Review changes to public
files and the allowlist. Do not put credentials or real data into public source.

## Deployment remains disconnected

The workflow has no Pages write or OIDC permission, Pages environment, deployment
action or endpoint for creating a deployment. It uses no secrets apart from
the ephemeral GitHub token for read-only metadata. This applies to every trigger,
input and rerun. `pages-release-isolated` does not use the real environment.

Future V4.4.3.2: create a single shared **pages-release** concurrency group for
ordinary publication and rollback. Use cancel-in-progress false, environment
approval, then recheck the newest main SHA immediately before deploying the
already verified same-run artifact by its exact unique name. No checkout or
project scripts in the privileged job. The current workflow simulates
the eligibility decision only. GitHub may replace pending jobs when the queue
fills and ordering is based on waiting time, not commit order. In a three-run
race, reject any queued SHA that differs from main when it reaches the gate.
A newer push between the freshness check and the deploy request can still leave
a short window where the previously current commit is deployed first. The
shared group serializes subsequent publishes. Do not assume transactional
compare-and-swap behavior from Pages.

Future actions reviewed in design: actions/deploy-pages
v5.0.1 (368f82528645a54fb793d4d04e342629a3f51346, Node 24).
Direct upload of the already tested artifact.tar avoids repackaging by
upload-pages-artifact v5.0.0 (fc324d3547104276b827a68afc52ff2a11cc49c9),
which wraps the same upload-artifact v7.0.0 pinned by this workflow.
Compatibility of actual deploy remains for the authorized migration.

## Recovery and retention

Retain the archive itself, SHA, GitHub artifact ID and run ID, package hash,
manifest hash, quality results and a timestamp in a release record. Target
three verified healthy packages for 90 days after real migration. Current
isolated artifacts request seven days. Public GitHub repositories can
configure retention within 1–90 days, subject to tighter parent policies.
The repository retention endpoint returned 403 with the current credential.
Confirm the effective cap and usage before relying on 90 days. If retention
is insufficient, an authorized owner can retain three byte-exact archive
copies and metadata in existing controlled storage, without purchasing a
service. Verify the archive before reuse. An expired or deleted archive cannot
be promoted from a stale record.

Future rollback requires independent approval. It selects a specific documented
healthy archive by known digest, preserves its bytes and is explicitly exempt
from ordinary latest-main eligibility. The isolated test restores the retained
package byte-for-byte, with no rebuild. If the first migration fails before
any healthy artifact exists, separately authorize returning Pages to main:/.
Check what current main would expose before changing the source. This fallback
can make excluded debug, development and backup files public again.

To reverse this infrastructure change, revert its commits together in an
isolated worktree and compare the resulting tree to the base
d2d95865e5bda09eb0065012d224e127dfae4d6c.

## Migration prerequisites

Actions permissions, effective main protection and retention checks via REST
returned 403. The owner should review Settings → Rules → Rulesets and Settings
→ Branches for main, Settings → Actions → General for allowed actions, default
token access and retention, Settings → Pages for source authority, and
Settings → Environments → github-pages for branch policy and required reviewers.
Confirm prevent self-review and identify a real second reviewer. A manual run
by the author is not independent approval. No setting is changed here.
Independent TLS validation and migration of pre-existing Action runtimes remain
open. Cache tests revalidate in an isolated server and do not change public
cache policy.
