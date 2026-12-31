# Security notes

## Secret handling

- Never put bot tokens, webhook secrets, AI keys, Cloudflare API tokens, private user
  data, or production `.dev.vars` files in Git.
- For local work, copy `.dev.vars.example` to `.dev.vars` and use synthetic credentials.
- Deployed secrets belong in `wrangler secret put`; the plain-text `vars` section is
  for non-sensitive values only.
- Rotate a Telegram bot token immediately if it is exposed. Removing it from Git
  history does not revoke it.

## Controls currently in source

- Webhook secret header comparison, JSON size cap, JSON/update shape validation, and
  a unique D1 update inbox.
- Telegram Mini App `initData` HMAC verification using the Bot API Web App algorithm,
  constant-time hash comparison, and a 24-hour freshness limit.
- D1 tenant membership checks and filtering by active tenant before media queries.
- Media records require approved moderation state, redistribution permission and
  general access class before serving.
- Authenticated report submissions are bound to an authorized media item and
  reporter identity; reason values are allowlisted and duplicate reports are
  constrained by the D1 schema. This records reports only; it does not remove media.
- R2 is bound privately; responses are non-cacheable and set content/security headers.
- Bot menu callbacks are allowlisted and privileged navigation is restricted to an
  owner-configured Telegram account in private chats. Menu sections do not perform
  administrative actions yet.
- Group `/connect` and moderation commands query Telegram's current chat-member role;
  moderation additionally requires the caller's `owner` or `admin` row for that
  tenant/chat. The connected tenant is namespaced to the Telegram chat ID.

The active Worker router uses opaque random sessions whose SHA-256 digests are stored
in D1; the browser receives only an `HttpOnly`, `SameSite=Strict`, `Secure`-on-HTTPS
cookie with a 30-minute lifetime. The media route rechecks the session, active tenant
membership, approval, redistribution permission, and general access class on every
range request. Logout deletes the session record. Never place session values in URLs
or logs.

`src/worker/media.ts` is an unreferenced legacy module containing the old transferable
URL implementation. It is not imported by the Worker entry point and has no routed
endpoint, but should be removed after the source-edit safeguard on that file is
resolved. Do not import it or use its `stream-token` contract.

## Not yet implemented

There is no complete tenant role lifecycle, webhook queue/replay, distributed
rate-limiter, permission doctor, owner-console API, user deletion/export flow,
independent age-verification provider, media takedown workflow, antivirus/content
classification scanner, or formal security review. Do not expose this Worker publicly
as a completed product until these controls and the open checklist are addressed.

All media ingestion and redistribution require explicit authorization. Never bypass
Telegram protected-content settings or redistribute content without rights. Block,
report and remove illegal, exploitative, nonconsensual and underage material; this
repository contains no media fixture.
