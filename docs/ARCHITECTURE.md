# Architecture and boundaries

## Initial vertical slice

- **Cloudflare Worker (`src/worker`)**: health, Telegram webhook, bot menu callbacks,
  Mini App media catalog, and guarded R2 stream handlers.
- **D1 (`migrations`)**: tenant identities, membership, update inbox, media metadata,
  moderation and forwarding domain records, scheduled content, workflow runs, and
  billing reconciliation records.
- **Private R2**: bucket binding only. Do not configure a public custom domain.
- **React Mini App (`src/app`)**: media-library presentation only. Community and
  owner administration remains in Telegram.
- **Secrets**: Workers secrets in deployed environments; `.dev.vars.example` contains
  placeholders only.

The initial source is a foundation, not a fully connected operating system. Domain
tables describe planned phase boundaries; a table is not evidence that the associated
bot behavior or API is implemented. See `PROGRESS.md`.

## Trust and data flow

1. Telegram posts updates to `/telegram/webhook`. The Worker compares Telegram's
   configured secret header before parsing the bounded request body.
2. The D1 inbox uniquely records each `update_id` before dispatch. Updates are
   deduplicated; external Bot API side effects cannot be made exactly-once by D1
   alone. Failed updates require operator review until a queue-backed recovery worker
   is implemented.
3. Mini App requests send the raw Telegram `initData` in an authorization header.
   The Worker verifies the Web App HMAC and freshness, then reads active tenant
   memberships before selecting media. The Mini App must be served from a trusted
   HTTPS origin and configured with the exact API origin.
4. Media catalog queries return only general, approved and redistribution-permitted
   records. Restricted material is hidden because no age-verification provider is
   integrated. Private R2 objects are never returned directly from listing APIs.
5. Community data is tenant-scoped in queries. A future cross-community feature must
   require explicit opt-in and must not infer shared membership or reputation.

## Scale path

The current Worker is request/response oriented. For a production rollout, use a
Cloudflare Queue for webhook dispatch and media ingestion, a Dead Letter Queue and
bounded consumer concurrency for retries, Durable Objects for per-chat ordering and
rate coordination, and Cron Triggers for scheduled work and retention. Use R2 lifecycle
policies, tenant storage quotas, D1 indexes and read-path measurement before sharding.
Cloudflare free-tier quotas and limits change; check current account-specific limits
and pricing before importing data or enabling high-volume jobs.

Do not promise historical Telegram message access: Bot API access is limited to
messages the bot can receive or authorized APIs explicitly expose. Protected content
must not be copied or redistributed. Bot API file size and download limits vary by
method and deployment; larger authorized uploads need an independently permitted
ingestion path and tested storage/transfer infrastructure.
