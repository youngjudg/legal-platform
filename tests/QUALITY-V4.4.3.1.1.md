# V4.4.3.1.1 — Release validation and consultation startup

Manifest parsing rejects duplicate object members at every nesting depth and
nonstandard JSON constants. Validation checks exact field sets, integer types,
size bounds and hash syntax. The package receipt, source identity, allowlist and
comparison with committed bytes still apply. The schema and 33-file allowlist
are unchanged.

Consultation starts in LOADING with a disabled fieldset. The ordered deferred
scripts cover configuration, data, common navigation, identity/session, State,
Controller, schedule, demo session/recovery, catalog and page. Platform UI and
CSS enhance presentation. The bootstrap listens for required script failures
before their tags and publishes a fixed status and Console code. State and
Controller perform the existing configuration validation. READY requires
successful construction, restoration and first render. Any startup failure or
15-second deadline enters FAILED for the rest of the navigation. The deadline
is a startup usability limit for same-origin static demo resources and includes
all dependencies. It does not change any policy deadline. A manual reload and
a customer-page link remain available in the startup status area. There is no
automatic retry. Browser resource diagnostics remain visible in DevTools.

Recovery writes during startup are staged. They are forwarded only after initial
render succeeds. Session expiry, owner checks, invalid-record policy and demo
payment transitions continue to use the existing session module. The HTML
references the updated page script with a new version and an integrity hash.
When changing the page script, update its integrity hash in consultation.html
and run the artifact conformance test. The tests cover the previous HTML with
the new script and the new HTML with old script bytes. Public cache policy is
unchanged.

## Follow-up outside this scope

- index: verify display fallback when configuration or Platform UI is unavailable.
- customer: verify the guest fallback, logout and service links under missing dependencies.
- customer-auth: verify that missing authentication scripts close all form operations.
- lawyer: verify dashboard readiness independently of the blue-tick config checks.
- lawyer-auth: verify that required resource failures also disable affected actions.
- Independent TLS, older Actions runtime migration and administrative prerequisites
  for real Pages migration remain open.

## Rollback

In an isolated worktree, revert the implementation and test commits of the
affected change together. For consultation include the HTML, versioned script,
integrity check and browser test wiring. For Manifest include its parser and
contract tests. Verify the resulting tree against the corresponding baseline
paths and rerun surviving conformance tests. No Pages setting is involved.
