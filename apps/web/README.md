# @rota/web

Setup and operations are in the [repository README](../../README.md).

## Outfit planning and laundry

Wear allowances count logged wears, including separate days. Reaching the allowance starts an automatic laundry period; the garment becomes available with zero wears after the configured number of days (four by default). Tomorrow's suggestions preview these return dates without changing actual wear history. Laundry shows expected returns and lets you mark a piece back clean early, postpone a late return until tomorrow, or send a piece to the basket early. Clothes below their allowance stay partly worn even after a long gap; shoes and bags have no automatic laundry cycle.

Expected returns are estimates. Changing the turnaround or editing wear history recalculates them. An explicit clean return overrides the estimate; washing before logging today's outfit allows that wear to count, while washing after logging resets it.

For a clean top every other day, choose the starting date in Settings. The day’s “Clean top” checkbox overrides that schedule for that date.

`bun run test:planning-db` checks planning, garments, laundry and retries against PostgreSQL. It creates and removes its own disposable database, applies the generated migrations, and uses deterministic model and weather responses. It only accepts a localhost database connection. The root `bun run check` includes it, and CI always runs it against its Postgres service. Locally it runs only when `DATABASE_URL` is set, because the script loads no `.env.local`: after generating the development environment and starting the local database, run `bun --env-file=.env.local run test:planning-db` in this directory.

## Family accounts

The configured GitHub account remains the administrator and owns the existing wardrobe. Sign in once and open **People** to create an invitation. Share its code directly; the recipient enters it at `/join` and registers a passkey. Codes expire after 24 hours, are stored only as hashes, and can be cancelled. To recover an account, issue a recovery code and verify the recipient yourself before sharing it. Redemption replaces their passkeys and revokes their existing sessions. Suspending access revokes sessions and outstanding codes immediately; restoring access retains the wardrobe.

Each person has a separate wardrobe, settings, location, daily notes, history, and proposals. Administrators can inspect wardrobes through a separate read-only view. Adding a passkey requires a sign-in within the last ten minutes. Passkeys are bound to the hostname in `BETTER_AUTH_URL`; changing that hostname requires registering credentials for the new hostname.

**People → Usage and costs** uses USD rates per million tokens defined in `src/shared/ai/api-prices.ts`. Outfit suggestions, garment analysis, and photo orientation all call Claude Opus 5.5 (`claude-opus-5-5`) at high effort through the Claude API with `ANTHROPIC_API_KEY`, using [Anthropic’s standard rates](https://platform.claude.com/docs/en/about-claude/pricing). Output usage includes thinking tokens; images count as input. A request Opus 5.5 declines falls back server-side to the model Anthropic recommends for the refusal's category, Claude Opus 5 or Claude Opus 4.8, at that model's rates; the estimate then counts every attempt, including the declined one, which may not be billed. Rota does not request prompt caching; one-hour cache writes would leave the cost unknown. Foundry GPT-Image-2.5 Flare (studio pictures) uses explicitly labelled [OpenAI reference rates](https://developers.openai.com/api/docs/models/gpt-image-2.5-flare): $5 text input, $8 image input, $30 image output. GPT-Image-2.5 Sunburst (outfit collages) uses the same [OpenAI reference rates](https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst), checked on 11 October 2026. Microsoft has not yet published Foundry rates for these models, so the invoice may differ. Foundry cached input remains unknown because its modality split is unavailable. Each attempt snapshots the rates, source, and estimate basis; historical estimates are unchanged when code rates change. Unknown models, deployment aliases, incomplete usage, and interrupted requests stay unknown. Provider invoices remain authoritative.

## Authentication checks

`bun run test:family` exercises real PostgreSQL and Chromium WebAuthn registration, additional passkeys, recovery, suspension, account isolation, billing records, and accessibility of the new screens. It requires a dedicated local database named `rota_family`, configured through `config/dev.local.yaml` and generated with `bun standards dev-env`. Apply migrations and build first. The check creates and removes its own demo accounts and runs a temporary server on port 3211. `FAMILY_SCREENSHOT_DIR` optionally captures demo-only screenshots with access codes hidden.

`bun run test:oauth` checks the previous-schema migration and real Better Auth GitHub callbacks against an empty local database named `rota_oauth`. It uses the generated environment, replaces only GitHub HTTP transport with deterministic fixtures, and verifies existing-account reuse, new-account creation, encrypted tokens, session reads, and rejected identities/state. Recreate this disposable database before each run.
