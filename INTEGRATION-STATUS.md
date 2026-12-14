# POS ↔ Bishop Website integration status

Updated: 2026-12-14

## Contract discovery

**Blocked: no authoritative integration contract was found.** The requested `docs/integration-api-v1.md` was not present in the fetched `Dassa3x/Bishop-web-site` reference branch (`arena/fedc4b04-bishop-web-site`). The supplied previous website branch name `arena/fa138dc5-bishop-web-site` was not advertised by `git ls-remote` for that repository; the visible branches were `arena/fedc4b04-bishop-web-site` and `main`. The expected API contract is also absent from the checked-out POS repository.

No endpoint paths, HTTP methods, event schemas, authentication header formats, deduplication rules, or field-level privacy rules have been inferred. The POS does **not** send integration requests and no POS-to-website connection has been tested.

## POS-side groundwork

- SQLite migration 8 creates a durable `website_outbox` with unique event IDs, entity version, event type, JSON payload, retry state, attempt count, next-attempt time and error/acknowledgement fields.
- Software-project and milestone changes enqueue reduced project/milestone status events in the same transaction as the project update. These are local pending records only; no HTTP sender is enabled.
- The Software Division dashboard reports pending queued events and states that no events have been transmitted.

## Not implemented / not verified

- No contract-compatible API URL configuration or credential entry.
- No Electron `safeStorage` protection for a website credential (none is accepted or persisted).
- No HMAC-SHA256 request signing, HTTP sender, automatic schedule, manual Sync Now, retry/backoff worker or acknowledgement handling.
- No contract-confirmed product publishing controls or product/repair/warranty event mappings.
- No website receiver, duplicate-delivery integration test, version-conflict test, offline recovery test, or privacy review against a published schema.
- No independent website deployment or POS-offline website continuity test was executed in this change.

## Independence

The existing `web/` application has its own package manifest and dependency lockfile and the root POS renderer build targets the Electron POS sources rather than the website. This change adds no website dependency or website runtime to the POS. The repository still contains the legacy website source directory; it was not deleted or moved. Repository-level separation/deployment acceptance remains unverified.

## Next unblock

Publish or provide the authoritative `docs/integration-api-v1.md` in the website repository and push the intended website branch. Then implement the sender and receiver strictly to that contract, using isolated test databases and only the explicitly approved fields. Keep synchronization visibly disabled until request signing, deduplication, retry behavior and end-to-end tests pass.
