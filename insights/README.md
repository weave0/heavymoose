# Listening Room counts and TV mode

The web player counts successful app boots (including reloads), first playing events per recording and listens after 30 seconds of media progress or 90% for shorter songs. A pause or recovery on the same track preserves the counter. Natural repeats start over. These are aggregate estimates, unsuitable for royalties or unique listener counts. Automated traffic can inflate totals. Offline events, blocked requests and opted-out devices are omitted. Native Android and YouTube are outside this implementation.

The production origin alone sends events. Your collection → Listening stats opts out on this device. GPC and DNT suppress sending. No cookies, persistent listener identifiers, search terms or diagnostics are sent. The Worker stores random per-event receipts for deduplication until the daily purge (roughly 24–49 hours) and retains UTC day totals. Review disclosure, consent requirements, infrastructure logs and request limits before launch.

## Release

1. Run node --test insights/test.mjs on Node 22.13+ and node insights/tv.cjs with Playwright installed. The browser test intercepts all traffic locally.
2. Provision a separate D1 database within the approved budget. Apply schema.sql. Copy wrangler.example.jsonc to a local config beside it and set the database ID. Bundle worker.mjs with Wrangler from this checkout so the track allowlist matches the release. Rebuild whenever catalog IDs change.
3. Test with an isolated local database. Check the route for conflicts, add endpoint rate limits and verify the privacy notice before enabling the exact production route. The Origin check deters cross-site browsers but cannot authenticate public submissions. Never route the music files through this Worker.
4. Deploy the collector before the player. Check accepted events return 204 and malformed data returns 400. Run report.sql in the private D1 console for rolling 30-day counts and track rankings. Match track keys against listen/catalog.json. There is no public report endpoint.
5. Use the existing fully hydrated preview and release process. Confirm no preview submissions. Smoke-test the production opt-out. Roll back the player and remove only this Worker route if needed.

## Remote checks

Open /?tv=1 or Your collection → TV mode. Up/down moves through songs, left/right reaches transport controls, down returns to the selection, Enter activates a button. Check Exit TV, Back, media keys, long titles, focus visibility, automatic advance and resume on real hardware. Browser keyboard tests do not certify a Fire TV package. Test Fire OS and Vega separately before distribution.

## Private artist snapshot

From the repository root after the collector is live, use an authenticated Wrangler installation and run the following in a shell with pipefail enabled. Keep the output outside the public build.

    npx wrangler d1 execute heavy-moose-listens --remote --json --command "SELECT day,kind,track,total FROM daily WHERE day >= date('now','-29 days')" | node insights/dashboard.mjs > "$HOME/heavy-moose-report.html"

Open the local HTML file to switch periods. Regenerate to refresh. The report has no remote scripts, credentials or network calls. Error events include network, decode and unsupported media errors, excluding aborts. Hidden page errors may include retries and do not establish that a phone was locked.
