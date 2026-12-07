# Project governance

- Start with the requested scope, approved base SHA and target branch. Report PR and SHA for each result.
- Read [platform policy](docs/PLATFORM-POLICIES.md) for product rules and module boundaries, [quality and security](docs/QUALITY-SECURITY.md) for evidence and gates, and [roadmap](docs/ROADMAP.md) for status and dependencies.
- Keep one owner for each rule. Link to it from other documents. Treat code, configuration and tests as implementation evidence and report mismatches.
- Batch relevant reads and checks. Reuse successful evidence for the same SHA and configuration when it covers the acceptance criterion. Rerun when changes, failures, environment differences or missing evidence justify it.
- Get separate authorization before changing approved policy or crossing the current phase's repository, data or release boundaries.
