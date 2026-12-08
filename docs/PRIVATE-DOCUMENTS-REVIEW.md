# B1.7 isolated private documents

Validated bytes and document metadata live in separate PostgreSQL tables in
one transaction. This gives uploads all-or-nothing publication and avoids
orphaned files if a database transaction fails. Parser staging files are
private temporary files, closed on success or failure. The storage boundary
can be replaced with a separately designed private store. No external storage
is configured. A nullable server-owned reference reserves room for future
service or case integration. Client-supplied case linkage is disabled.

Version allocation and download/grant decisions serialize on the document
row. The owner and version-granted lawyers may retrieve only structurally
valid synthetic-cleared content when the isolated switch is enabled.
Management and anonymous requests have no content access. The synthetic grant
boundary is internal and has no sharing endpoint. Upload and download switches
default off. No external scanner or public static route exists.

Threats covered include direct-object access, stale version permissions,
untrusted filenames, oversized multipart bodies, ZIP expansion and XML
entities, embedded active structures, corrupted storage, and inconsistent
writes. Parser workers have time, memory and CPU bounds and suppress parser
diagnostics. They are resource-limited processes, not hardened sandboxes.
Structural validation does not establish malware safety. Operational resource
budgets under aggregate load, parser sandboxing, authenticated scanner
integration, infrastructure log review and complete ASVS remain open.

## Decisions reserved for future approval

Retention, permanent deletion, soft deletion and restoration, account
quotas, paid capacity, sharing, exceptional management or emergency access,
post-service retention, judicial/legal holds, operational backups and recovery,
deletion from backups, operational storage provider and audio/video activation.

## Resume review

Draft PR #15 uses the accepted B1.6.7 base. The resume review added early
per-file enforcement during multipart streaming, alongside the existing
batch limits and post-parse validation. The regression exercises the exact
configured byte boundary and rejection of the next byte. This review was
performed by the implementer. Independent security review and operational
release remain open.
