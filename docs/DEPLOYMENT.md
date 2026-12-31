# Deployment and owner acceptance

No infrastructure is created and no service is deployed by this repository.

## Local

1. Install Node.js 20+ (CI uses Node 22) and npm.
2. Run `npm ci`; copy `.dev.vars.example` to `.dev.vars`. Local placeholders are not
   production secrets. Use a dedicated test bot and non-sensitive test data only.
3. Configure `MINI_APP_ORIGIN` to the local UI URL and `VITE_API_ORIGIN` only when
   the API is served from a different origin.
4. Run `npm run db:migrate:local`, `npm run worker:dev`, and `npm run dev` in separate
   terminals. Verify `/healthz`; the Mini App requires an actual Telegram Web App
   launch context for verified identity.
5. Use `npm run check`, `npm test`, `npm run build`, and `npm audit`.

## Owner setup (only after the code review and explicit authorization)

1. Create a Cloudflare account/project, D1 database and private R2 bucket in the
   selected region. Review current Cloudflare quotas, data locality and pricing.
2. Replace the `database_id` placeholders in `wrangler.toml` with the intended D1 IDs.
   Keep production and preview databases/buckets separate. Do not add a public R2
   domain. Confirm access controls and backup/restore procedures first.
3. Set `MINI_APP_ORIGIN` to the final HTTPS Mini App origin and configure Telegram's
   BotFather Web App domain. Set the Worker `VITE_API_ORIGIN` at build time only if
   API and UI origins differ.
4. Add Worker secrets using `wrangler secret put TELEGRAM_BOT_TOKEN` and
   `wrangler secret put TELEGRAM_WEBHOOK_SECRET`. The webhook secret must be a random
   1–256 character Telegram-supported value; use a high-entropy value. Set
   `OWNER_TELEGRAM_IDS` as a non-secret environment variable containing comma-separated
   numeric IDs, then verify every ID out of band.
5. Apply `npm run db:migrate:remote` only after reviewing the SQL and confirming the
   target environment. Do not run deployment or remote migrations without explicit
   owner authorization.
6. Configure a webhook URL ending in `/telegram/webhook` using Telegram's
   `setWebhook` with the same `secret_token`. Restrict allowed update types to the
   implemented message and callback types. Do not paste the bot token into logs or
   issue text.
7. Deploy through the approved GitHub Actions/Cloudflare process only after
   deployment automation and rollback checks are configured. This repository's CI
   verifies code but does not deploy.

## Live acceptance checklist

- [ ] Confirm health endpoint and Worker/D1/R2 binding access with synthetic test data.
- [ ] Send valid and invalid webhook signatures; verify invalid input is rejected.
- [ ] Deliver the same test update twice; confirm only one inbox row exists.
- [ ] Exercise `/start`, `/help`, `/status`, all 14 module callbacks, and unauthorized
      callback denial using test accounts.
- [ ] In an isolated test group, verify `/connect`, `/warn`, `/mute`, `/ban`, `/kick`,
      and `/unban`; repeat each as a non-admin and an unlinked tenant member.
- [ ] Validate initData with Telegram's official test launch flow and reject stale or
      modified data.
- [ ] Test cross-tenant catalog and playback denial, moderation state, redistribution
      permission, protected content exclusions, and restricted-content denial.
- [ ] Verify `Range` responses (`206`, `416`, seek, resume) against private R2 objects;
      confirm no object has a public URL and no credential appears in logs.
- [ ] Confirm the media session cookie is Secure on HTTPS, HttpOnly, SameSite=Strict,
      absent from URLs, and revoked on logout.
- [ ] Back up D1/R2 metadata and verify restoration in an isolated environment.
- [ ] Test Telegram FloodWait handling and documented retry/incident procedures.
- [ ] Get an owner decision and explicit authorization before charging, sending
      broadcasts, enabling real payments, or importing/redistributing any community
      content.

## Platform limitations

The Telegram Bot API does not provide arbitrary access to old group/channel history.
Bots receive updates according to membership, privacy mode and Telegram API behavior;
they cannot lawfully bypass protected content. `getFile` has platform constraints;
the local Bot API server has different limits but is separate infrastructure to operate
and must not be used to circumvent access or content restrictions. Large 100 MB,
500 MB and 1 GB ingestion/playback have not been verified here. Cloudflare plan limits,
R2 egress policy, Worker duration and D1 throughput must be checked against the
selected account before promising those sizes or thousands of high-volume communities.

Telegram Stars invoices, payment reconciliation, AI provider integrations, Queue
consumers, Durable Objects and production deployment are not configured by this
initial repository implementation.
