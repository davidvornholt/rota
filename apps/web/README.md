# @rota/web

## Outfit planning and laundry

Wear allowances count logged wears, including separate days. Reaching the allowance starts an automatic laundry period; the garment becomes available with zero wears after the configured number of days. Tomorrow's suggestions preview these return dates without changing actual wear history. Laundry shows expected returns and lets you mark a piece back clean early, postpone a late return until tomorrow, or send a piece to the basket early. Clothes below their allowance stay partly worn even after a long gap; shoes and bags have no automatic laundry cycle.

Expected returns are estimates. Changing the turnaround or editing wear history recalculates them. An explicit clean return overrides the estimate; washing before logging today's outfit allows that wear to count, while washing after logging resets it.

A clean top every other day starts from the date chosen in Settings, and the day's "Clean top" checkbox overrides that schedule for that date.

`bun run test:planning-db`, part of `bun run check`, checks planning, garments, laundry and retries against a disposable localhost PostgreSQL database with deterministic model and weather responses. CI always runs it. Locally it runs only when `DATABASE_URL` is set, so after starting the development database run `bun --env-file=.env.local run test:planning-db` in this directory.

## Family accounts

The GitHub account in `GITHUB_ALLOWED_ACCOUNT_ID` is the administrator and owns the `personal` wardrobe. The administrator creates invitations under **People** and shares each code directly; the recipient enters it at `/join` and registers a passkey. Codes expire after 24 hours, are stored only as hashes, and can be cancelled. To recover an account, issue a recovery code and verify the recipient yourself before sharing it. Redemption replaces their passkeys and revokes their existing sessions. Suspending access revokes sessions and outstanding codes immediately; restoring access retains the wardrobe.

Each person has a separate wardrobe, settings, location, daily notes, history, and proposals. Administrators can inspect wardrobes through a separate read-only view. Adding a passkey requires a sign-in within the last ten minutes. Passkeys are bound to the hostname in `BETTER_AUTH_URL`; changing that hostname requires registering credentials for the new hostname.

**People → Usage and costs** estimates each request's cost from the rates in `src/shared/ai/api-prices.ts`. Each attempt stores its rates, source, and estimate basis, so changing the rates leaves past estimates alone. Unknown models, incomplete usage, and interrupted requests stay unknown, and provider invoices remain authoritative. A request Claude declines falls back server-side to another model at that model's rates, and the estimate counts every attempt, including the declined one, which may not be billed. Rota doesn't request prompt caching, because one-hour cache writes would leave the cost unknown. Cached image input stays unknown because its modality split is unavailable.

## Authentication checks

`bun run test:family` exercises real PostgreSQL and Chromium WebAuthn registration, additional passkeys, recovery, suspension, account isolation, billing records, and accessibility of the new screens. It requires a dedicated local database named `rota_family`, configured through `config/dev.local.yaml` and generated with `bun standards dev-env`. Apply migrations and build first. The check creates and removes its own demo accounts and runs a temporary server on port 3211. `FAMILY_SCREENSHOT_DIR` optionally captures demo-only screenshots with access codes hidden.

`bun run test:oauth` checks real Better Auth GitHub callbacks against an empty local database named `rota_oauth`, which it migrates. It uses the generated environment, replaces only GitHub HTTP transport with deterministic fixtures, and verifies existing-account reuse, new-account creation, encrypted tokens, session reads, and rejected identities and state. Recreate this disposable database before each run.
