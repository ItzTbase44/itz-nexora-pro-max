# IT’z Nexora Pro Max

**One Bot. Every Community. Total Control.**

IT’z Nexora Pro Max is an original, multi-tenant Telegram community operations
platform. This repository is in its initial implementation phase; consult
[`PROGRESS.md`](./PROGRESS.md) for what is implemented, verified, and still
outstanding. In particular, this is not yet a complete community-management
suite and has not been connected to a live Telegram bot or Cloudflare account.

## Local development

Requirements: Node.js 20+ and npm. Install dependencies with `npm ci`, then run
`npm run check` and `npm test`. `npm run dev` starts the Vite Mini App.

For local Worker development, copy `.dev.vars.example` to `.dev.vars`, set
synthetic/local secrets, create the local D1 database, then run `npm run worker:dev`
and `npm run dev`. Vite proxies `/api` to the loopback Worker on port 8787.
Never put real bot tokens or Cloudflare credentials in source control.

## Deployment

See [`docs/DEPLOYMENT.md`](./docs/DEPLOYMENT.md) for Cloudflare resource setup,
webhook registration, migrations, deployment, and platform constraints.
[`docs/SECURITY.md`](./docs/SECURITY.md) describes the trust boundaries and
security controls. No external service is activated by this repository.

The Mini App is a **media library only**. Operational settings and administration
belong in Telegram. Media appears only after an authorized ingestion path has
stored an approved record and private R2 object; the application ships with no
demo media and does not provide a public R2 bucket.

The initial group command slice supports `/connect`, `/warn`, `/mute`, `/ban`,
`/kick`, and `/unban`. Run `/connect` in a group as a Telegram administrator before
moderation commands; each action checks Telegram administrator status and the tenant
role. Other menu sections are explicitly informational and do not execute actions.