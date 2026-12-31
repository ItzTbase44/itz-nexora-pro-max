# Implementation progress

Updated: 2026-12-31

This status distinguishes code that exists from behavior that is tested and from
external integrations that have not been configured. No live credentials, services,
payments, external broadcasts or deployments have been used.

## Pull request readiness

The current branch remains a partial checkpoint and is not production-ready. The
active media routes now use server-side expiring sessions and recheck tenant
membership for streaming; a legacy, unreferenced bearer-URL module remains and is
called out in `docs/SECURITY.md`. This branch must be reviewed for that unreachable
legacy source, the incomplete admin/owner pathways, and missing live platform tests.
No live credentials or services have been used.

## Phase status

| Phase | Status | Evidence / remaining work |
|---|---|---|
| 1. Architecture, schema, security | **Foundation implemented; incomplete** | Worker config, D1 tenant/webhook/media/audit schema, Telegram `initData` verification, webhook secret check and dedupe are present. Media uses a hashed expiring session cookie and origin checks. No full RBAC/owner API, privacy deletion or independent security review. |
| 2. Group & Channel | **Group moderation slice; otherwise incomplete** | `/connect`, `/warn`, `/mute`, `/ban`, `/kick`, `/unban`, Telegram admin checks, tenant role checks, moderation/audit records, `/start`, `/help`, `/status`, five-language bot menu copy and callback tests exist. Channel management, welcomes, captcha, spam/raid automation, approvals, forum features and complete UI localization remain. Further Telegram admin handlers are blocked by the host denial on `bot.ts`; do not route around it. |
| 3. Forward & Bulk | **Queue engine and schemas; creation/management handlers blocked/incomplete** | Durable bulk item state, leases, bounded cron consumer, `copyMessage` delivery, dedupe reservation, Telegram `retry_after`, exponential retry and unknown-delivery dead-letter behavior are implemented in `scheduler.ts`. No safe user-facing route/command creation or pause/resume UI is wired; `bot.ts` handler edits were denied by the host. No arbitrary history enumeration. |
| 4. Ingestion / R2 | **Opt-in ingestion foundation; incomplete** | Authenticated update ingestion requires tenant ingestion and redistribution opt-ins, skips protected media, enforces standard Bot API 20MB size and D1 storage quota, dedupes source messages, streams authorized files into private R2, records media pending review, and stores Telegram video thumbnail when available. Viewer report submissions are validated and deduplicated in D1. No admin control UI for opt-ins, report review/takedown workflow, automatic video-thumbnail generation, album gallery, large-file infrastructure or live R2 integration test. Automatic retention deletion was not enabled because the host denied the irreversible purge action. |
| 5. Mini App / player | **Secure library and basic playback** | Responsive React catalog, categories, search, cursor pagination, persisted display/language/auto-next preferences, Telegram profile display, localized accessible navigation, keyboard-close player, video/audio progress resume, opt-in next-item playback from the loaded authorized catalog, favorites, watch history and media reporting are wired. Quality transcoding, age verification, browser playback authorization and full copy localization remain. |
| 6. AI / automation | **Independent automation preview slice; incomplete** | Workflow and automation-run tables, AI config and usage tables exist. A strict bounded pure workflow parser and tenant-scoped dry-run evaluator validate literal conditions and return proposed actions without dispatching them. No live trigger wiring, action executor, provider client, fallback, quotas, memory or injection defense. Missing AI credentials are documented; no generated responses are faked. |
| 7. Owner / subscriptions | **Schema and config placeholders only** | Subscription/plan and payment reconciliation records exist. No Stars invoice handlers, activation authorization, owner console, emergency stop, tenant administration or usage APIs. |
| 8. QA, reliability, deployment | **Local checks and CI foundation** | CI runs typecheck, unit tests, production build and npm audit. Synthetic tests cover initData, session authorization, private stream ranges, ingestion opt-in/dedupe, moderation, command/callback coverage and scheduled delivery/retry. Webhook inbox reclaims failed/stale updates with a five-attempt ceiling; cron performs bounded bulk/post work and cleanup. No standalone linter, live provider/R2 acceptance or high-volume resilience test. |

## Test evidence

Tests in this repository are synthetic/unit tests; they are not evidence of live
Telegram, Cloudflare D1/R2, Stars, or AI provider behavior. All eight migrations
apply to a fresh in-memory SQLite database. The latest local checks passed:
`npm run check`, `npm test` (32 tests across 9 files), `npm run build`,
`npm audit --audit-level=high` (zero advisories), `git diff --check`, and
`wrangler deploy --dry-run`. The latest Wrangler dry-run reported 90.92 KiB total
upload (21.52 KiB gzip) and did not deploy. Earlier Wrangler D1 local migration checks
covered migrations 0001–0003. Tests exercise webhook validation/dedupe/retry,
session authorization (including expired sessions and age-class denial), private
stream ranges, ingestion opt-in/dedupe, moderation, media report persistence/validation,
Mini App preferences/localization/authorized-catalog next-item selection, callback
registry, scheduled delivery/retry, and catalog query binding. The owner
acceptance checklist is in `docs/DEPLOYMENT.md`. Browser smoke at 390x844 verified
responsive rendering, no horizontal overflow, and the theme toggle. A follow-up
390x844 browser smoke verified Profile preferences render without a Telegram session,
Arabic navigation switches the document to RTL, and language preferences persist
locally without horizontal overflow. Authenticated launch and playback were not tested.
Maintainer-approved GitHub Actions run 52949327482 passed install, typecheck, tests,
production build and dependency audit for PR head `cf40805`. Maintainer-approved run 52959736232 passed CI for `7914d84`. The subsequent independent automation preview slice passed 13 local Node runtime assertions; its full repository CI must run after push. Linting is not configured; no lint result is claimed. No
live integration or independent security review is claimed.

## Immediate next implementation checklist

1. Remove the unreferenced legacy `src/worker/media.ts` file after the source-edit
   permission safeguard is resolved; ensure it cannot be reimported.
2. Add integration tests against isolated D1/R2 for route authorization, session
   revocation and media ingestion; test manual review and takedown.
3. Implement safe admin command handlers for linked chats, forwarding route and
   bulk-job creation, pause/resume, approval and permission-checked lifecycle.
4. Implement secure Admin/Owner RBAC, community linking and audit flows.
5. Implement a queue-backed webhook/job pipeline with bounded concurrency,
   idempotent deliveries, FloodWait recovery and dead-letter tooling.
6. Add media review/takedown, video thumbnail fallbacks, album UI and retention
   controls before exposing the Mini App to users.
7. Implement channel controls, approval publishing, and completed route/job
   lifecycle; add consent-based AI and automation.
8. Complete profile/preferences, quality/auto-next, Mini App localization and
   multilingual accessibility, plus subscriptions and owner console; run the
   documented live acceptance plan after owner authorization.
9. Run independent security/CodeQL review and continue the review PR checklist; do
   not deploy, charge, or activate live services without owner authorization.
