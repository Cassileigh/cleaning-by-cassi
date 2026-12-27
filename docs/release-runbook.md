# Cleaning — operations

## Shared preflight

Run `npm run prepare:pr` on Node 22 after the last edit. It performs a locked
install, applies the pinned formatter, and runs the unchanged full preflight.
The launcher uses the current Node executable and npm lifecycle CLI, including
on Windows. Windows source fingerprints use Git index executable bits because
filesystem stat does not represent them; use Git to record intended mode changes.
Use a native supported Worker runtime: WSL 1 cannot run the pinned Linux Worker
binary on this host. Do not count an incomplete preparation as a pass.
It records a local SHA-256 fingerprint only after success and rejects source
changes during validation. `npm run verify:prepared` rejects subsequent edits,
including docs, lockfiles, new/deleted files and executable bits. It never stages
or commits files. The receipt stays inside Git metadata, outside the repository.
Before publishing, verify it; after fetching the published commit, run
`npm run verify:prepared -- <full-sha>` to compare its actual tree. Connector/API
publication must use these same validated bytes. A receipt is local convenience,
not trusted CI evidence or a replacement for the mandatory browser/release gates.
Do not publish formatter diagnostics or hand-edit guessed formatter output.

Classify failures by their first failing step: formatting/install/build/test,
browser/accessibility, security evidence, promotion, or live verification. Read
the failed log before changing code. A missing exact-main CodeQL scan requires
restoring that scan, then the security gate and provider build; longer waits or
old-scan acceptance cannot repair a scan that never started. A successful old
live revision is not proof that the new main deployed. Keep the failed evidence
and verify the entire resulting release chain before closing the incident.

Smoke concurrency is scoped by event and revision. Scheduled/manual monitoring
must not cancel the push run required to trigger post-deployment Integrity.
Keep Integrity's successful, same-repository main-push restriction unchanged.

For a Smoke revision mismatch, retain actual/expected SHAs and timestamps and
compare Workers Build, cache-busted Integrity and final release observations.
A successful build does not prove every request served the new revision. Smoke
uses unique request queries plus no-cache/no-store headers; a mismatch still
fails. Do not bypass the final assertion or retry until green without evidence.

Use Node 22 and `npm ci`. After the final edit, run `npm run format` and
`npm run preflight`. Preflight runs formatting, repository and history security
scans, regression tests, production build, generated deployment-target validation,
type checks, Worker dry run and all-severity dependency audit. Quality CI invokes
those same `check` and `audit` commands. Browser and post-deployment gates remain
separate and mandatory. Formatting includes instructions and package.json.
Do not commit temporary diagnostic replacements for format:check.

## Protected release and build

Follow AGENTS.md and QUALITY.md. main is the only production branch. Use scoped
temporary PRs, preserve unrelated/dependency work, pass all five exact-head Actions
checks on an up-to-date branch, then merge with expected head SHA. No bypass,
direct main push, force reset, weakened gate or retry-until-green. Auto-merge only
under these protections; delete temporary heads after verified merge. Observed
ruleset 23093180 has no bypass; zero human approvals does not waive PRs/checks.

Safari and Browser Diagnostics run on `macos-15-intel`, a standard runner that is free for
public repositories. `macos-latest` is Apple silicon, and from December 23 to 27 GitHub had
none free for about half of the attempts on both sites, each cancelled after 15 minutes.
Real Safari still runs and still blocks a release.
Do not move to `macos-26-intel` without a trial: on December 27 the same Safari 27.2 passed 8 of
8 runs on macOS 15 and could not be opened by its driver in 8 of 8 runs on macOS 26.

Cloudflare Workers: main, root /, npm run build, **npm run deploy**.
The deployment command checks exact-main approved/rejected Git refs, clean
checkout and Workers build revision, then validates the production Worker target
before `cf deploy --prebuilt` uploads the built Worker. Direct `cf deploy` or
Wrangler bypasses the release gate and is prohibited. The Worker is defined by
`cloudflare.config.ts` and the `worker` section of `engineering.config.json`;
`wrangler.json` is retired and the deploy guard rejects it. Pull-request branch
builds, if enabled in the dashboard, are not production evidence. If a production
build fails closed before approval (gate timeout or a transient `git ls-remote`
error), retry that exact build once after the approved ref names the same SHA. A
Safari job cancelled because no macOS runner was acquired ran no tests; re-run it
rather than treating it as a test result. A runner checkout failure (github.com
unreachable or 503) also ran no tests. Production Integrity shares one concurrency
group per SHA, so a later Smoke event can cancel the Smoke-triggered run; then run
Integrity manually on `main` (`workflow_dispatch`) for the deployed SHA. Roll back
by
reverting on `main` through a normal PR so the gated pipeline redeploys.

When approval arrives more than ten minutes after the push, the Release Approval job also
asks Cloudflare for a new build of `main` through a Deploy Hook. That build runs the same
gate, so the hook can never release an unapproved revision. The hook address is a
credential: it lives only in the GitHub Actions secret `CLOUDFLARE_DEPLOY_HOOK` and is never
printed. Without the secret nothing is sent, and the manual retry still applies. If
the job fails after publishing approval, fix the hook and re-run that job. A push Smoke run
waits up to 45 minutes for its release; scheduled and manual runs still wait 15.

The release publisher uses the trusted workflow revision and ephemeral GitHub
token; it checks the latest five exact-main push workflows and current main before
publishing the configured dedicated refs. Missing, malformed, stale or unavailable
evidence fails closed. Both approval and rejection for one SHA mean rejection.
A corrected exact-SHA run may replace rejection within the twelve-minute window.
No Cloudflare GitHub PAT is required by this verifier. Existing account secrets
are not deleted or rotated by this code migration.

## Validation and production

Run `npm ci`, `npm run format`, and `npm run preflight` as described above. Keep exact
dependency/action pins, full-history checkout, minimal explicit read permissions
and persist-credentials: false. Never print secret detector matches.

Preview: astro preview --host 127.0.0.1 --port 4321 (Cloudflare runtime).
Preserve headers instead of removing CSP to fix loopback upgrade failures.
Candidate integrity uses fixed http://127.0.0.1:4321 and exact build SHA; only
local HTTP-upgrade/readiness-503 exceptions. Production requires HTTPS/readiness 200. Both reject unexpected redirects. Preserve native Safari, real WebKit and
Chromium, themes, keyboard/quote retry coverage; providers are mocked, no mail.
Keep build.inlineStylesheets: never and external same-origin styles.

Lighthouse retains the configured budgets and site routes with three fixed samples; each sample must pass; only the noindex
receipt omits SEO. Inspect diagnostics; do not retry poor scores just to pass.
The runner captures each attempt's stdout/stderr before reading its report and
retries only recognized NO_NAVSTART trace-capture failures, at most twice; missing, malformed, unrelated and low-score results
fail. Safari checks DOM, stylesheet, font and transition readiness directly,
then applies unchanged geometry assertions. Unrelated subresources can hold
the document at `interactive`. Its separate safari-diagnostics directory survives WebKit's
output cleanup. Attach attempt evidence to the linked local issue/PR.
Main Quality requires exact-main fresh Actions/JS/TS CodeQL, no warnings/errors
and zero open alerts through bounded complete pagination. Missing/malformed/API/
stale evidence fails closed; no install, cache, persisted token or alert-write
permissions in inventory. Private Dependabot/secret inventories remain separate.

After merge inspect five main gates and Workers Build. /api/release must match
the exact SHA; verify Smoke then Integrity. Integrity uses trusted workflow SHA,
release SHA as data, no package cache, three stable confirmations, both domains/
eight routes, CSP/security/SEO/API/static checks and ending revision recheck.
Old healthy deployment, CodeQL completion or release endpoint alone is insufficient.
Investigate mixed revision/policy. Daily/manual checks remain available; Integrity
is post-deployment, never a circular pre-deployment requirement.

HSTS preload: both apexes were submitted to hstspreload.org on December 18, 2026.
Before adding any DNS name under the domain, make sure it serves valid HTTPS
(Cloudflare-proxied or with its own certificate); browsers will refuse plain HTTP
for every subdomain. While listed, do not drop `preload`, `includeSubDomains` or the
one-year max-age from the Worker header or the Cloudflare edge HSTS setting. Removal
goes through hstspreload.org's removal form and takes months to reach browsers.
Check status at `https://hstspreload.org/api/v2/status?domain=<apex>`.

## Recovery and account evidence

tests/deployment-rehearsal.test.mjs invokes actual npm deploy with mocked evidence
and a non-deploying `cf` sentinel. It is not live rejection/rollback. For an
account exercise identify known-good version/SHA, bindings, migrations, scheduled
handler and secret compatibility. Prefer isolated Worker/test bindings, crons off,
no live mail credentials. Exercise rejection/restore, check routes/status/revision
and actual independent notification receipt. Never intentionally break heartbeat.
Live rollback needs agreed maintenance window and version compatibility. Record
sanitized outcomes. Source cannot certify WAF, MFA, credential scope or account state.

`/.well-known/security.txt` expires December 22, 2027. Renew its date before then
after confirming both contact routes still work.

## Email health

- Cloudflare invokes `src/worker.ts` at 10:00 and 11:00 UTC. The scheduled handler
  converts the event time to America/Chicago and only sends for 05:00, covering
  CST/CDT without a seasonal configuration change. Provider processing can delay
  arrival; 05:00 is the scheduled start, not an inbox-delivery deadline.
- Sender: `Cleaning by Cassi <quotes@cleaningbycassi.com>`; recipient:
  `jordanakstulewicz@cleaningbycassi.com` only, from `mail.healthRecipient`.
  Cassi receives no scheduled health email. Customer quote notifications retain
  their separate `mail.recipient` business address; customer confirmations are unchanged.
- Quote notifications, customer confirmations and the heartbeat share
  `src/mail.ts` and the production Worker's `RESEND_API_KEY`. No new secret is
  required. No customer record or quote is created.
- There is no public health-send endpoint, caller-selected recipient or special
  token bypass. HTTP requests still use the Astro handler and existing middleware.
- Event times more than 15 minutes old or over a minute in the future are ignored.
  A stable date-only payload and `daily-email-health/YYYY-MM-DD` key deduplicate
  retries within Resend's retention window, including across deployments.
- Each request times out after ten seconds. There are at most three attempts with
  short backoff for transient errors. Non-retryable provider responses fail.
  Success requires HTTP success plus a nonempty provider ID. Exceptions and raw
  provider responses are never logged; exhaustion fails the scheduled event.

### What it proves

Receipt establishes the scheduled production Worker, its mail credential, shared
sending code and delivery to this mailbox worked for that message. It does not
exercise a real Turnstile challenge, customer form completion, or every customer
mailbox. Existing mocked API/browser contracts cover validation and response
behavior; production smoke rejects invalid submissions without sending email.

Read-only Resend inspection on September 20 found the domain verified and sending
enabled. Recent business notifications and customer confirmations were marked
delivered. This is evidence for those messages only, not a guarantee of future
delivery. Customer identities and message bodies are not retained in this audit.

### Monitoring and response

A separate daily ChatGPT delivery monitor is intended to check Resend at 05:10
America/Chicago for that day's exact subject, sender and recipient. Its activation
is confirmed separately after deployment; the repository alone cannot enable it.
It must not send a replacement email that would conceal a failed Worker job.
Missing, bounced, failed or still-pending delivery should notify the owner through
ChatGPT, independent of the email channel. A provider `delivered` event confirms
receiving-server acceptance, not inbox placement or that the owner read it.

If missing: inspect the Cloudflare scheduled-event result, production revision,
Resend delivery event and domain status. Check credential configuration privately;
never copy a credential into a ticket or public workflow log. Distinguish provider
acceptance from delivery. Do not weaken Turnstile or the quote endpoint to test it.

### Validation and rollback

Unit tests mock all network calls and cover winter, summer, both DST transitions,
stale events, fixed recipient, stable keys, missing configuration and failure
handling. Build/type checks and deployment dry run must include the custom Worker
entrypoint. Existing browser and five release gates remain mandatory.

To disable the email job through a reviewed change, set `triggers.crons` to `[]`
and deploy through the normal gate. Keep the shared mail transport and HTTP
handler. Pause the separate delivery monitor when intentionally disabling sends.
No production rollback has been performed as part of implementing this check.

Only the owner-authorized fixed-recipient 05:00 Chicago heartbeat is the scheduled
real-mail exception. Do not send real quote test emails. Current observations and
acceptance gaps live only in project-state.md.

## Physical-device acceptance

Status: protocol prepared; actual iPad/VoiceOver results not yet supplied.
Automated axe, keyboard, WebKit and native Safari tests remain separate evidence.
No real quote or email is required for this protocol.

Record the release SHA from `/api/release`, device, OS/browser version, date,
text-size/display settings and tester before starting. Repeat in light and dark.

1. With VoiceOver, traverse the homepage headings, landmarks, navigation, service
   area/contact section and footer. Confirm meaningful names, sensible order and
   decorative imagery skipped. Activate the skip link and verify main is reached.
2. Visit About, Services, Pricing, Quote, Review and Privacy using touch and an
   attached keyboard. Verify Tab/Shift+Tab, visible focus, Enter activation and
   no keyboard trap. Check navigation after back/forward cache restoration.
3. On Quote, read every field label, required state and grouped option. Leave the
   hidden spam trap untouched. Submit an empty form only: confirm native required
   errors are announced and the relevant control is reachable. Do not submit a
   populated real form to test this protocol. Success/retry paths are mocked in CI.
4. Increase text size and zoom to 200%, then test a 320 CSS-pixel equivalent width
   for reflow. Check clipped labels, horizontal page scrolling, fixed elements
   obscuring focus, contact email wrapping and scrollable header reachability.
5. Enable Reduce Motion, change theme while on a page, rotate portrait/landscape,
   and verify menus, links, focus and readable contrast remain usable.
6. Record failures with route, exact steps and screenshot where helpful. Never
   record customer data. Record pass/fail/not-tested for each step; not-tested is
   not a pass. Attach evidence to the current roadmap before closing CBC-06.

## Shared engineering configuration and verification

The shared Browser Diagnostics workflow runs manually and on diagnostic/configuration
pull-request changes, only against the local preview.
It retains screenshots, traces, preview logs and a JSON summary. Homepage and the
configured public status page are checked. Baseline failures fail the diagnostic
run; deliberately altered CSS/JS/header modes are observations, never release
acceptance. External requests, local writes and service workers are blocked;
header experiments do not follow redirects. No provider or form delivery is tested.

`engineering.config.json` supplies explicit repository/release-ref identity,
public routes, form selectors/encoding, theme capability and fixed mail identity.
The common scripts and browser workflows are shared; site interaction suites
remain selected explicitly and must not be dropped. Run `npm run verify:peer --
/path/to/peer-checkout` after final formatting. It compares shared components
and normalized lockfiles, then requires both complete engineering inventories.
Every implementation file has an explicit classification; shared files require
identical bytes, site adapters reject independent client behavior, and pending
extractions fail completion. Classification/source equality does not prove release
or private-account acceptance. New or deleted implementation files must update
their existing `engineering-inventory.json` entry before publication.
Use `SITE_DISABLE_INSPECTOR=1` only for restricted local preflight environments;
production defaults are unchanged. Native Safari still requires macOS CI.

The common Lighthouse runner uses the locked Playwright Chromium, three samples
for quality and accessibility, and requires every applicable score to meet the
unchanged threshold. At most two retries apply solely to trace-capture failures;
missing/malformed reports, process failures and score failures never retry.
All samples, attempts, assets and process diagnostics remain under `.lighthouseci`.
Historical single-sample/median results remain evidence for their recorded revisions only.

The shared form-health monitor checks visible UI, empty-form validation, security
bootstrap and unverified API rejection; it cannot prove successful delivery.
Operator Alert watches failed trusted production, release and form-health runs.
Its canary changes only `.github/alert-canary` and never touches production or
mail. Actual alert creation/owner receipt requires separate evidence.
The optional provider-evidence validator remains operator-authorized and is not
called by Actions. Mailbox receipt, MFA, credential scope and recovery evidence
remain distinct from source checks; no real quote test is authorized here.

The shared production Smoke workflow installs locked verification dependencies,
waits for its exact Git SHA at `/api/release`, verifies both hosts and configured
readiness/content markers, and sends only a deliberately unverified rejection
probe. Integrity follows a successful same-repository main push Smoke run using
the trusted controller revision; it checks that exact deployed SHA, headers, SEO,
assets, redirects and TLS. Scheduled/manual runs also pin their expected revision.
A source comparison (`npm run verify:peer -- /path/to/peer`) checks shared
implementation and complete file inventories; it never substitutes for each site's
current-head gates or deployment.

Responsive and Safari workflows retain `chromium-page-captures` and
`webkit-page-captures` artifacts for seven days, including successful runs.
Review representative homepage, form, policy and error captures in both themes
after a canvas change. The shared suite scrolls to load images before capture;
passing automation does not certify the original iOS Full Page screenshot path.

## Account database

### Business dashboard rollout

Migrations `0007_clients.sql` to `0010_planner_imports.sql` were applied to production on
December 27, 2026, before the merge, from recovery bookmark
`00000013-00000000-0000514e-eb29579c90033a89ed280c358eb5cae5`. They only add tables and
columns; the resulting schema matches `migrations/` and existing rows were untouched.
`0011_apple_regulars.sql` adds one table and was applied the same day from bookmark
`00000018-00000000-0000514e-0055d2982767d75fc58dddcc506ff765`. `0012_client_payments.sql` adds
a client column and an index to money records and was applied from bookmark
`00000019-00000002-0000514e-125a2a9a41f534df5891016dfb8d3818`; the table was empty. Apply a new
file before its code deploys. This database has no `d1_migrations` history table, so `cf d1 migrations apply` would start
again from the first file and fail on tables that exist. Run only the new file's SQL, after
taking a bookmark, and compare the schema afterwards. Cloudflare sign-in is separate from
GitHub. Browser tests use only the loopback preview's throwaway database.

The photo reader uses `@cf/google/gemma-4-26b-a4b-it`, which Cloudflare hosts, on the
owner's instruction of December 27, 2026. Its [terms](https://ai.google.dev/gemma/docs/gemma_4_license)
lead to Apache 2.0 and it asks for no agreement request, unlike the earlier Llama model.
One synthetic page drawn in a rough hand was read correctly that day (four visits kept, a
personal entry and an unclear one left out) for about 9 of the 10,000 free daily Neurons.
That is one test, not an accuracy rate, and real handwriting is untested.
[Workers AI](https://developers.cloudflare.com/workers-ai/platform/data-usage/) states it
keeps no inputs or outputs of such requests and does not train on them. Do not upgrade plans
or silently use an external provider. The app reserves two photo calls per Central day,
including failures; this cannot measure other account usage. No autonomous Agents SDK is
needed for extraction or deterministic schedule comparisons.

After a normally verified activation release, use a synthetic planner photo first. Confirm
no booking before review/save and no duplicate on retry. Never use a real client photo as
an automated test. No photo bytes are retained; draft access expires at 24 hours and rows
are physically cleaned up on the next successful import. To disable, deploy the reviewed
`enabled: false` configuration; manual entry and saved bookings remain available.

Accessibility CI loads business tests inside the serial calendar file. WebKit runs the
business file separately; do not add a second parallel accessibility copy that races its
database resets. Inspect 320/1440 captures and run the unchanged exact-head/main gates.
Application rollback may leave additive tables intact; never delete customer data to roll back.

D1 database `cleaning-by-cassi` in the Cleaning account, bound as `ACCOUNTS` through
`worker.database` in `engineering.config.json`. Schema changes are numbered files in
`migrations/`. Apply a new one to production before merging code that needs it, and
take a D1 Time Travel bookmark first. Never put a person's row in a migration, and
never read or change rows without the owner's request.

## Quote alert keys

The Worker secret `WEB_PUSH_KEYS` is one P-256 pair as base64url,
`<65-byte public key>.<32-byte private scalar>`. Make it where it is saved and never print
it. Replacing it stops alerts on every device until each owner next opens `/account`,
where the page signs up again by itself. Removing it hides the section and stops sending.
