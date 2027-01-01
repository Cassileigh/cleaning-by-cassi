# Quote and status security contract

Reference: AlienX status disclosure fix `de943476d1fd32a5ac13d8e37f2ad30259e21d2e`.
Its later status rebuild reintroduced vendor-specific configuration details;
this implementation keeps generic public protection/delivery checks.

## Quote request chain

`/privacy` explains quote information use; `/terms` provides website terms.
Both are linked from the footer and quote notice. Terms distinguish a quote request
from a confirmed booking and preserve existing starting-price and separately quoted
first-cleaning/add-on descriptions. Service arrangements remain directly agreed
with Cassi; no new fee, cancellation rule or consent field is added.

1. Reject cross-origin submissions when an Origin header is supplied. Origin checks are not authentication; Turnstile remains mandatory.
2. Accept only URL-encoded or multipart forms. Read at most 30,000 bytes before parsing, regardless of Content-Length. Malformed forms return 400; unsupported types return 415; oversized requests return 413.
3. `faxNumber` is a spam trap, never a contact field. Absent or one empty string is acceptable. Any nonempty value, including whitespace or a file, returns 403 `quote-rejected`. Duplicate scalar fields and uploaded files are rejected. No fake success, redirect, Turnstile call, or email send occurs for a populated trap.
4. Validate required fields, lengths, control characters, selection allowlists, positive square footage and calendar dates. Escape all user content included in HTML email.
5. Fail closed if the Turnstile secret or hostname list is missing. Verify token success, hostname and `quote` action with a bounded request.
6. Send to the fixed business mailbox from the fixed verified sender. The submitted address is only the reply-to and confirmation recipient. Require both a successful Resend HTTP response and a nonempty email ID before returning success.
7. A customer confirmation is best-effort after business acceptance. Its failure does not turn an accepted business request into a retry prompt. No provider response bodies are logged.
8. JSON clients receive `ok: true`; native forms receive a no-store 303 to `/quote-success`. The enhanced form requires both HTTP success and `ok: true` before navigation.

## Limits of these checks

The optional discovery section accepts a source from the shared
`REFERRAL_SOURCES` allowlist, a referrer name (100 characters maximum), and
group/business/other details (250 characters maximum). Facebook groups, Facebook
pages/posts, business cards at local businesses, flyers, Google, personal referrals
and other sources are distinguished. Empty or omitted fields remain valid. The
fields inherit duplicate/file/control rejection, HTML escaping, and canonical
retry identity; all three appear in the business notification only. Collecting
these details does not promise a discount or automatically award referral credit.

Quote notifications and customer confirmations use the shared `src/mail.ts`
transport. The authorized daily operational email uses that same transport and
production credential but is invoked only by the Worker's scheduled handler.
Its `mail.healthRecipient` is separate from the business `mail.recipient`:
daily health mail goes only to jordanakstulewicz@cleaningbycassi.com; genuine
quote notifications continue to Cassi. No CC/BCC or runtime destination override
is accepted by the fixed health transport.
It cannot bypass any quote validation or accept a caller-selected destination.
See [email-health.md](release-runbook.md#email-health).

A Resend email ID proves provider acceptance, not inbox delivery. Delivery/bounce verification requires provider events or mailbox confirmation. Canonical submitted fields and the submission ID produce stable, separate business/customer Resend idempotency keys; fresh Turnstile tokens and request IDs do not change those keys. Deduplication lasts only for the provider's retention window, not indefinitely. There is no durable application queue. A honeypot is supplemental, not a substitute for Turnstile or edge abuse controls.

The protection readiness check requires a nonempty secret, at least one nonempty configured hostname, and a callable quote rate-limit binding. Missing configuration returns 503 for GET and HEAD without probing providers. Logs retain fixed failure categories and request/provider IDs, not arbitrary exception messages or provider response bodies.

Middleware enforces eight attempts per ten minutes in a bounded isolate-local map, plus the configured `QUOTE_RATE_LIMITER` Cloudflare binding (eight per minute per IP within an edge location). Missing or failing bindings return 503 before provider calls; exhausted limits return 429 with Retry-After. Both quote URL forms share limits. Cloudflare counters span isolates within a location, but do not provide a strict worldwide quota. Namespace `2107100912` is reserved for this site's quote limiter in this repository.

`/api/status` reports local readiness, not an end-to-end provider probe. Generic protection/delivery values reflect required bindings, not a test email or live challenge verification. It returns 503 for missing bindings, supports bodyless HEAD, rejects other methods, disallows caching, and omits vendor names, runtime metadata and echoed request identifiers. It still intentionally publishes generic readiness; this is not a private diagnostics endpoint.

## Account sign-in chain

`/account` and `/account/<action>` are this site's own sign-in. Accounts, sessions
and data are never shared with AlienX or the ordering app. Code lives in
`src/account/`; no public page imports it. `/api/quote` loads one part of it, the quote
alert, only after the business email is accepted, outside the answer and with every
fault caught, so a fault there cannot stop or slow a quote.

1. No public sign-up. A row in `people` with `active = 1` is the only way in.
2. Every form POST needs an exact `Origin` match, the bounded shared form parser and
   an empty `faxNumber`. Asking for a code also needs Turnstile action `account`.
   Asking for and entering codes both use `QUOTE_RATE_LIMITER` under `account:<ip>`.
   Any missing binding fails closed.
3. An address is answered the same way whether or not it has an account. The email is
   sent after the response, so timing does not reveal it either.
4. Codes are eight random digits, work ten minutes, five tries, once, and only in the
   browser that asked. One person is sent at most ten an hour.
5. Sessions are 32 random bytes in a `__Host-`, Secure, HttpOnly, SameSite=Lax cookie
   for 30 days. The database holds only SHA-256 digests of codes and tokens.
6. Switching a person off ends their access on the next request. Each person sees and
   can end only their own devices.
7. Face ID and fingerprint sign-in are passkeys, checked by the shared
   `src/passkey-engine.ts`. Adding one needs a signed-in session; user verification is
   always required. A challenge is random, tied to one browser and purpose, and works
   once within five minutes. Asking for one uses `QUOTE_RATE_LIMITER`. Only the public
   key is kept. Passkeys belong to the bare domain, so they work with and without `www`.
   Emailed codes always remain as the way back in.
8. Pages and answers are `no-store` and noindex. Logs never hold an address, code,
   token or provider body.

`node --test tests/sign-in.test.mjs` runs the real handler against the real migration
with network and mail mocked. `tests/sign-in.spec.cjs` covers the page.

## Quote alerts

An owner can turn on push notifications for a device on `/account`. An alert says only
that a quote arrived: no name, address or answer reaches the lock screen, the push
service or a log. The email is still the record; alerts are best effort and never retried.
`src/web-push-engine.ts` (shared) signs and encrypts them and accepts only the known push
services as addresses. `push_devices` keeps at most ten devices a person. Signing a device
out, or switching a person off, stops its alerts; a sign-in that only runs out does not.
The Worker secret `WEB_PUSH_KEYS` holds `<public>.<private>`; without it the section is
hidden and nothing is sent. These keys are this site's own, never AlienX's.

## Quote requests

After the business email is accepted, a copy of the request is saved in `quote_requests`
without holding up the answer. The email stays the record: a failed copy is logged by request
ID only and never retried. The delivery key makes a repeated send one row. `/clients/quotes`
shows copies to signed-in owners with days that would fit, worked out from the ZIP code or
town only. Nothing becomes a client until an owner saves the filled-in profile, and nothing is
booked by itself. Every copy, converted or not, is hidden at 60 days and deleted by the daily
schedule (`src/daily-upkeep.ts`); an owner can delete one sooner. The privacy page says so.

## Owners' menu

`src/workspace.ts` names every private page once. The header, each section's tabs and the
dashboard tiles all read it, so no private page adds a menu of its own. "Back" goes to the page
the owner came from, using the browser's same-site `Referer` or the `back` value a form keeps in
its address. Only this site's known private pages, higher up than the current one, are accepted;
anything else falls back to the parent page. Saving a visit returns to the same view as Back.

## Private calendar

`/calendar`, `/calendar/day` and `/calendar/edit` answer only a signed-in person whose role is `owner`;
everyone else is sent to `/account`, for reading and for changes. Rules live in
`src/account/calendar.ts`. Form POSTs need an exact `Origin`, the bounded shared parser
and named field limits. Pages are `no-store`, noindex and left out of the sitemap. Logs
never hold client details. Dates are Central wall-clock text, so clock changes do not
move a visit. Changing "this and later" ends the old run and starts a new one, which
keeps past visits as they were. The form asks people not to write door or alarm codes.

Saving first checks the day. An overlap, a gap shorter than the drive, an idle
hour or a 45-minute drive holds the save, offers better times and nearby days, and still
allows "Save it anyway". The goal is less time in the car: choices
are ranked by the driving they add to the whole day, and a workable time is also held
when another saves 10 minutes or more, or when it means a trip for one client while
another day is already nearby. `/calendar/day` suggests a shorter visiting order. Days
start and end at the public starting landmark on the service map (`HOME_BASE` in
`src/consts.ts`). An owner may choose another ZIP code (`planner`, never a street address). Repeats are checked 90 days ahead. Drive times are estimates
between ZIP code centers in `src/account/zip-places.json`, taken from the public-domain
2025 U.S. Census ZCTA Gazetteer within 75 miles of Menasha. Client addresses are never
sent to a map service; Directions opens Apple Maps only when someone taps it.

`/calendar/apple` connects one published iCloud calendar, for owners only. The link works
like a password for that calendar: it stays in `apple_calendar`, is never shown again,
logged or sent anywhere but Apple. The shared `src/calendar-feed.ts` requests only
`pNN-caldav.icloud.com/published/…` addresses over HTTPS, checks every redirect the same
way, and limits time and size. The copy keeps the date, time, length, title, location and
an optional amount in cents. Cleaning supplies a function that recognizes dollar amounts
such as `$120` and `$120.50` in event notes. Missing, malformed or conflicting amounts
need review in Apple Calendar. Notes, alarms and guest details are never saved.
The copy is read again when an owner opens the calendar and it is 15 minutes
old. A failed read keeps the last good copy and says so. Nothing is written to Apple.

The dashboard and Clients group upcoming Apple visits by client name and flag missing
profiles and amounts. A leading “Cleaning” or “Appointment” label followed by a dash
or colon is removed before matching, display and profile creation. Initials and
hyphenated names are preserved. A label alone cannot create a client. Older profiles
are compared the same way without rewriting them. The original title still identifies
the Apple event and its repeat pattern. Explicit regular links take priority.
Matching ignores case and extra whitespace. A unique address can distinguish
same-name profiles. Archived and ambiguous matches go to review. The day plan and
profile show Apple's read-only details alongside any different saved address or price.

“Add as client” opens a review form with the date and an opaque digest of the selected
event in its URL. It checks the current copy on GET and POST and refuses a changed
event or a new match. Saving a profile needs the usual owner and origin checks and
guards against simultaneous duplicate inserts. The amount suggests a rate only.
Saving neither adds a booking nor marks a payment received. Repeating visits with
different amounts leave the suggested price blank for review.

`/calendar/regulars` offers repeating Apple events (three or more coming visits at one time,
at most one in five off the pattern) for review. Adding one is a same-origin owner POST that
names the exact pattern; it is found again first, then the client, booking, missing dates and
an `apple_regulars` row are saved in one batch. That row hides only Apple copies with the same
title, time and pattern dates, so anything else in Apple still shows. "Use Apple again"
removes the client's coming visits here and keeps past ones. Nothing is written to Apple.

A client's `flexibility` is `fixed` (same day and time), `day` (same weekday), `time` (same
time) or `flexible`. New regulars start `fixed`. No suggestion moves a `fixed` or `day` client
to another weekday. An owner can still move one by hand, after a warning that names the day.

A visit is moved by dragging it to another day on the month or week, or with Move in the week,
which works by keyboard and touch without scripts. Both are plain links to `/calendar/edit` with
a `proposedDate`; that read-only page has already checked the day, and only its Save writes.
Apple and completed visits can't be moved, and past days don't accept one. The shared
`public/drag-engine.js` holds no calendar rules.

An address with no known ZIP code uses its town's center from `src/account/town-places.json`
(2025 U.S. Census place and county subdivision Gazetteers, same radius), only when the town
is followed by Wisconsin or WI. Town names shared by several places are left out.

`tests/calendar.test.mjs` and `tests/route.test.mjs` cover the rules. `tests/calendar.spec.cjs` signs in to the
local preview's own throwaway database, never a real one.

The shared feed reader reuses identical recurrence expansions only within one read,
bounded to 64 patterns and 20,000 retained clocks. Arrays are copied before per-event
extra/excluded dates are applied. It retains no calendar data across reads and leaves
timezone, recurrence/count semantics and the existing speed budget unchanged.

## Private business workspace

`/dashboard`, `/clients`, `/clients/edit`, `/business`, `/calendar/week`,
`/calendar/blocks`, `/calendar/assistant` and `/calendar/import` check the same active
owner before reads or POSTs. They are no-store/noindex and excluded from the sitemap.
The public quote path does not create client records or import this workspace.

`clients.ts` owns stable IDs, contacts, pets, notes, frequency, preferred weekday/time,
flexibility and preliminary zone labels. Archive/reactivate replaces deletion. Profile
edits do not rewrite booking contact/rate snapshots. Links are explicit and removable; linking
a booking to another client takes that client's rate. Completion
does not imply payment. Linked history covers the past year and next 90 days, including
skipped individual visits. Existing unlinked bookings stay separate.

`schedule.ts` owns personal/unavailable ranges, reserving chosen hours each included
day without creating jobs, destinations or income. Fit checks include blocks and
uninterrupted inter-visit driving. Overnight cleanings fail validation; outside-work-hour
visits receive an advisory hold. Nested overlaps cannot hide behind shorter appointments.
Shorter-day suggestions never permute Apple events and are suppressed on blocked days.

`scheduling-assistant.ts` compares a bounded set of recurring days/times across the month,
respecting fixed preferences, time off and existing events. Existing series retain their
occurrence count; unknown travel cannot claim savings. It writes nothing. The booking
form re-reads current data and asks for one-visit or future-series scope before saving.
This is a one-client heuristic, not a global optimizer; the 90-day fit horizon is visible.

`business-report.ts` serves `/business/report`, read-only and for owners. It counts completed
visits still on the calendar at each booking's price, and actual records only. Estimated miles
come from the same ZIP and town centers, stay apart from recorded miles, and leave out days with
an unknown address. The records download has the same sign-in check, is never cached, and
quotes cells that a spreadsheet could run as a formula.

`new-client-days.ts` serves `/calendar/new-client`: a same-origin owner POST with a known ZIP
code or town, never a name or street. It keeps nothing and moves nobody. An offer fits the
booking form's overlap, drive and time-off rules on at least three quarters of its dates, and
names the others. "Use this day" is a link that only prefills the client form; saving that
opens the booking form, which checks again. A test compares its offers with those rules.

`month-planner.ts` plans all repeating visits over four whole weeks, starting on a Monday at
least three days away. It leaves alone fixed, unlinked and Apple visits, runs with a
cancelled visit (moving one would bring that visit back), and days with an unknown ZIP. Each
client appears in at most one change. A step moves one run or trades two, uses the booking
form's overlap, drive-time, working-hour and time-off rules, and is checked for 90 more days.
Work is capped by a check counter, not a clock. Approving is a same-origin owner POST naming
a step; the plan is worked out again and only an identical, currently possible step is saved,
in one D1 batch. Visits before the change keep their day, details and rate. Gas cost appears
only from figures the owner sees and can change, and those are not stored. The gas price starts
as the weekly Midwest average from the U.S. Energy Information Administration
(`src/gas-price-engine.ts`): one keyless request with nothing private in it, kept six hours. If
it is slow, old or changed, the field is left for the owner to fill in.

`business-records.ts` keeps explicit planned/actual income, expense and mileage entries
with integer cents/tenths of miles. Random keys deduplicate identical retries and reject
changed payloads reusing a key. Planned and actual totals stay separate. The private POST
fuel/time calculator stores nothing and excludes supplies, wear, taxes and other costs.
Estimated drive time never becomes actual mileage. Logs never contain private details.

`planner-import.ts` accepts an owner-selected signature-matched JPEG/PNG/WebP up to
512 KiB, with a streamed 1 MiB request bound. One fixed Cloudflare vision model receives
only the photo, month, owner-chosen fallback duration and fixed extraction prompt; client
profiles are not sent. Strict output has at most 20 rows. Two global atomic daily
reservations include failures. Uncertain names/dates/times are omitted; absent written
duration uses the disclosed owner fallback. Generated tools/commands/links are never acted on.
Owner-bound drafts expire after 24 hours. GET/preview never consumes rows. A one-time
claim and booking insert share one D1 batch; duplicate/expired/foreign claims abort it.
Every row needs individual review/save. Photos are not stored; expired rows are physically
removed on the next successful import. Model output and photos are never logged.

The shared Worker optionally declares `PLANNER_AI` and text `AI_ENABLED` from boolean
`worker.plannerAi.enabled`. False keeps it inactive; it is now on. Only one complete text
answer is accepted; tool calls, cut-off answers and other shapes are refused.
`public/photo-engine.js` redraws the chosen photo on the device, which brings it under the
upload limit and drops its location; the server still checks type and size itself. A draft
name matching exactly one active profile prefills that profile for the owner to review.
The two-call cap is not an account-wide
free-usage guarantee. No Google routing, separate agent service or paid AI SDK is provisioned.

Private redirects explicitly retain no-store headers. Astro/Vite local previews disable
remote bindings, so neither CI nor local browsing can invoke production AI or databases;
model calls in unit tests are mocked. Production bindings are unchanged by that setting.

## Regression checks

Run `node --test tests/api-contract.test.mjs`. The tests execute the actual TypeScript handlers with Worker bindings and all external requests mocked; they send no email. CI runs these tests before the build, type check, Worker dry run and dependency audit. Production smoke checks use a deliberately invalid Turnstile token and do not test successful email delivery.

GitHub Actions are pinned to verified release commit SHAs. Existing responsive and accessibility workflows remain in place. Passing these checks is not a guarantee that the repository has no vulnerabilities; review dependency and code-scanning findings separately.

## Assets and brand

September 22, 2026 source review:

- `DMSerifDisplay-Regular.woff2` identifies itself as DM Serif Display Regular,
  version 5.200, Colophon Foundry. Its embedded copyright identifies Adobe and
  Google and its license identifies SIL OFL 1.1. The original upload commit is
  `18dedd1`; its original download location is not established by Git history.
- Added `public/fonts/DMSerifDisplay-OFL.txt` with the embedded copyright and the
  [upstream family notice/license](https://github.com/google/fonts/blob/main/ofl/dmserifdisplay/OFL.txt).
  This restores the missing distribution notice without claiming a reproducible
  binary download history. Poppins already ships with `Poppins-OFL.txt`.
- `HeroCleaningGraphic.astro` had no importers, and its 220×230 image had no other
  references. Both unused files are removed. The current homepage hero remains
  `cleaned-living-room.webp` (1312×1199); no image was enlarged or replaced.
- The build decodes every shipped raster and generates existing AVIF/WebP variants
  without enlarging source images. Operation caching is disabled so decoded outputs
  can be replaced on repeated Windows builds. CI verifies actual image loading and layout.
- All existing Lighthouse budgets are retained. Lab measurements do not establish
  field Core Web Vitals; no additional tracking was introduced.

Keep shared PageLayout, brand colors/artwork, one-row header and visible Facebook
entry. Preserve shared service/frequency/add-on data; invent no pricing, surcharge
or referral reward. docs/brand originals are build inputs, not redundant docs.
All font licenses remain alongside fonts. Keep actual versions in package.json.

## Shared engineering ownership

`engineering.config.json` owns explicit non-secret site inputs for migrated
release/monitoring/browser tooling. `scripts/site-config.mjs` validates repository
and release-ref identity. Release verification uses the shared Git-ref verifier
and trusted approval publisher; the production target guard also runs at deploy.
The shared browser runner selects committed site interaction suites without
changing business forms or recipients. The shared form monitor uses empty-token
rejection only. Shared framework/CSP/integrity implementation is described below; exact-revision
release acceptance stays in the existing findings register.

## Shared release and validation implementation

Smoke requests use unique query identifiers and explicit no-cache/no-store request
headers, matching the freshness intent of release and integrity verification.
The final exact-revision assertion still fails on a changed or stale response;
there is no retry that converts a mismatch into acceptance.

`engineering.config.json` supplies site identity, routes, selectors, rendering/CSP
inputs and image transformations. `astro.config.mjs`, `src/security.ts`, release
metadata generation, integrity/SEO verification and production smoke use the same
implementation in both repositories. `/api/release` exposes only the generated
40-character revision with no-store caching. Site-specific status schemas remain
explicit inputs to verification. Shared heartbeat retries cancel failed response
bodies best-effort; cancellation errors never convert permanent errors into retries.
The 05:00 Chicago schedule, fixed recipients and stable daily keys are unchanged.

Owner-approved HSTS preload: `src/security.ts`, `public/_headers` and the integrity
contract send and require `Strict-Transport-Security: max-age=31536000;
includeSubDomains; preload`, matching the zone's Cloudflare edge HSTS setting. The
apex is submitted to the browser preload list, so every current and future
subdomain must serve valid HTTPS.

`npm run typecheck` runs `astro check` with `typescript` 6.x, then the TypeScript 7
compiler through the `typescript7` alias (`tsc --noEmit`). TypeScript 7 has no
classic compiler API, so `typescript` stays on 6.x for `astro check` and the
transpiling tests until `@astrojs/check` supports 7;
`tests/typescript-toolchain.test.mjs` enforces that split. The
security audit accepts an npm alias only as an exact pin locked to that registry
package's tarball with an integrity hash.
Quote validation responses may include `fieldErrors`, a map from known public form
field names to plain-text correction messages. The client associates those messages
through `aria-describedby`, marks invalid fields, focuses the first field in DOM
order, and clears only the corrected field on input/change. Existing descriptions,
values and submission identity are retained. Security/provider failures retain the
form-level error and fresh Turnstile requirement; no user-controlled HTML is rendered.

## Shared Worker configuration

`cloudflare.config.ts` (shared, byte-identical) defines the production Worker for
`@astrojs/cloudflare` 15 and the `cf` CLI. Site identity, custom domains and the
form rate limiter (binding name, namespace, limit and period) come from the
`worker` section of `engineering.config.json`; Turnstile hostnames are the
configured domains. An optional `worker.database` (binding, name, id) binds a D1 database
that another Worker fills; Cleaning sets none; AlienX uses it for uptime history. The compatibility date and flags, the `src/worker.ts`
entrypoint, observability and the 10:00/11:00 UTC heartbeat crons are shared. The
adapter adds `IMAGES`; sessions stay disabled, so no SESSION KV namespace is
provisioned. The build writes `.cloudflare/output/v1`, and `npm run deploy`
uploads its default Worker with `cf deploy --prebuilt` only after the release gate
and `scripts/verify-deploy-target.mjs`. That guard rejects a leftover Wrangler
config, a Workers Build name override for another Worker and built output naming
another Worker. `npm run check` runs `cf deploy --prebuilt --dry-run`; local and CI
browser suites serve the build with `astro preview` on port 4321. The committed
`worker-configuration.d.ts` keeps strict binding types and is maintained by hand,
because `cf workers types` infers the rate-limit and assets bindings loosely;
`tests/worker-bindings.test.mjs` fails when it drifts from the configured bindings.

## Shared navigation behavior

`public/navigation.js` owns active-link rail visibility and optional
`data-command-trigger` activation. It moves only the rail, reveals after font,
resize and page lifecycle changes, and disconnects observers before Astro swaps.
Re-executing the script does not duplicate handlers. It also sets `data-overflow` on the rail to `start`, `end` or
`start end` while links are clipped on those edges, updating on rail scroll,
resize, font and page lifecycle changes, and removes its scroll listener before
swaps. Each site's header styles turn that into an edge fade and drop the fade
while a rail link has keyboard focus. Site markup and styles stay
separate; neither a command button nor an extra navigation item is added to a site.

## Shared viewport activation

`public/viewport-activation.js` marks configured elements active while they cross
the viewport centre on touch devices that allow motion. The including page passes
`data-activation` JSON: selector, active class, media query, inset (0 to below
0.5) and optional motion attribute/event. A saved motion value of `off` keeps
elements inactive. It re-evaluates on media, preference, resize and Astro page
loads, disconnects before swaps and binds once per selector. A site that does not
include it is unaffected.

## Shared point field

`public/point-field.js` draws a picture out of up to 50,000 moving points with WebGL 2
transform feedback. A site file passes named shapes to `bindPointField`; the page puts
`data-point-field` JSON on one canvas: shape names, view numbers for wide and narrow
screens, a breakpoint, the motion attribute/event, and either `track` (chapters whose
scroll position moves between shapes) or `follow` (a form field whose value picks one).
Shapes are sampled in short slices from a seed, so a still picture made from the same
shape matches. The page must supply those stills: the scene does not run when motion is
off, data saving is on, WebGL 2 is missing or drawn in software, or the context is lost.
`data-state="live"` on the canvas marks when it does. It starts after load, pauses
off-screen and in hidden tabs, draws fewer points on slow devices and ends before swaps.
Elements marked `data-point-stat` receive the device's own numbers; nothing is stored or
sent. `public/tile-shuffle.js` reorders a group of tiles with a view transition.

## Shared particle field

`public/particle-field.js` fills containers with decorative particles. The
including page passes `data-particles` JSON: container selector, particle class,
particles per container (1–40), time zone, size and duration ranges, a theme list
and a fallback theme. Each theme names SVG symbol ids already in the page and hex
colors, and is either a fixed `MM-DD` range (which may wrap the new year) or the
`daysBefore` days up to the `n`th weekday of a month. The first matching theme
wins. Names, symbols and colors are validated; anything else stops the engine.
Each particle is an `aria-hidden` span with an SVG `<use>` and CSS variables
(`--particle-x`, `-y`, `-size`, `-duration`, `-delay`, `-drift`, `-spin`,
`-color`); the page's CSS animates it and handles motion preferences. Containers
are marked with `data-particle-theme`, filled once, and new ones are filled on
Astro page loads. A site that does not include it is unaffected.

## Shared application primitives

`src/worker.ts`, `src/mail.ts` and `src/email-health.ts` are identical across both
repositories. Mail identity, timeout, daily message/key and permission to send a
customer confirmation are explicit non-secret configuration. Scheduled/business
mail always uses the fixed recipient; only Cleaning's existing confirmation path
can use its validated customer address. The scheduled time and retry contract are
unchanged.

`src/status.ts` and `/api/status` share configuration-only readiness evaluation,
strict nonblank credentials/hostnames, callable limiter checks, bodyless HEAD and
405 responses with Allow. All status responses are no-store with a restrictive
CSP and no-referrer policy, preserved through middleware. Cleaning retains its
generic private schema; AlienX retains its existing configured-check metadata.
No status request calls a provider or consumes a limiter counter.

`/status` is a deliberately quiet visitor page: a footer link and a Quick links entry,
no header link and no browser script. A CSS squeegee,
broom and soap bubbles play once within five seconds, then rest; dust stays on the
floor, with no cleaning, when something needs attention. It renders the same readiness on
each request as four generic answers, is no-store, and never names a
provider or a missing setting. Shared `public/live-signal.js`,
`public/uptime-history.js` and `src/uptime.ts` are present for engine parity with AlienX
and are not used by any page or route here.

`src/form-engine.ts` owns bounded stream reads with reader cleanup, the bounded
isolate limiter, Turnstile verification, HTML escaping, email syntax and content
digests. Site routes still own their field schemas, limits, response copy and
retry payloads. Mandatory edge bindings and independent handler validation remain.
The peer verifier compares these engines and their shared regression tests. UI
behavior and remaining route/schema extraction are still open parity work.

## Shared challenge widget lifecycle

`public/turnstile-engine.js` owns single-instance rendering, reset, cleanup before
Astro swaps and rendering on page load. Duplicate initialization preserves the
current challenge; callbacks from a removed widget cannot update the next page.
Provider reset/remove exceptions do not interrupt form recovery. Failed render
attempts retain the site's error notification and can be retried on the next load.
Container resizes and root preference changes reevaluate adapter presentation;
only a changed size class/theme replaces the challenge. Adapters choose flexible
at 300px of available width and compact below it. AlienX uses its saved theme
when selected, otherwise the provider's automatic theme.
Site adapters retain their action, response-field name, size, callbacks and provider
bootstrap. The engine loads before those adapters; no challenge bypass or change
to server verification is introduced. Unit and mocked Chromium/WebKit cases cover
this lifecycle; they do not establish live challenge completion or mail delivery.

## Shared full-page canvas

Both headers run `public/canvas-ready.js` synchronously before form markup.
The body-positioned script waits behind the head's stylesheets and resolves
root/body styles before select insertion, avoiding stale ancestor styles in
WebKit 326092. Keep this script parser-blocking; the earlier head preference
script runs before Astro's generated CSS links and cannot provide this boundary.
It does not change theme selection, styles, form values or network permissions.

`src/styles/site-canvas.css` owns opaque, matching html/body backgrounds and a
viewport-height minimum on every HTML route. BaseHead imports it on normal,
policy, receipt and error pages. Site foundations supply `--site-canvas` from
their own theme palette as a fallback, plus constant --site-canvas-light/dark
values selected through the effective color-scheme. Page styles do not override
root backgrounds. Brand
surfaces, artwork and content remain local. Shared Chromium/WebKit coverage visits
all configured public routes and error pages at phone, tablet and desktop widths
in light/dark mode, plus explicit saved-theme precedence where supported. It
scrolls to load images before full-page capture and checks opacity, overflow and
image loading. Automated capture is separate from physical iOS Full Page acceptance.

## Shared application completion engines

Shared browser confirmation is display-only. After an accepted HTTP response with
`ok: true`, `public/confirmation-engine.js` keeps only the first name, fixed
success route and expiry in same-tab sessionStorage for ten minutes. A new submit
clears the previous name. Invalid, hostile, expired or unavailable storage retains
the generic heading. Rendering uses textContent, never HTML. Names do not enter
URLs or analytics; API contracts and email behavior are unchanged. A success-page
visit is not evidence of provider delivery or inbox placement.

`public/form-client-engine.js` owns asynchronous submission, cancellation,
stale-response suppression, timeout recovery, safe field errors, status/button
state and accepted confirmation hooks. Site adapters own fields, encodings,
validation rules, retry identity inputs, copy and fixed destinations. Failed
requests preserve entered values and require a fresh challenge. Page lifecycle
cleanup prevents departed forms from navigating or changing confirmation storage.

`src/form-request-engine.ts` owns shared edge/isolate protection orchestration
and configurable JSON/form request policy. `src/form-schema.ts` evaluates site rules;
`src/form-delivery.ts` requires successful provider HTTP plus a nonblank email ID.
`src/form-response.ts` owns no-store JSON, HTML-error negotiation, method headers
and accepted native redirects. Site schemas, message templates, recipients and
native response copy remain local.
Validation order and request-size, origin, honeypot, challenge, binding, abuse and
idempotency guarantees remain enforced by the preserved route regression suites.

`DocumentMetadata.astro` renders configured canonical, robots, social metadata,
fonts/icons and optional structured data. BaseHead supplies each site's inputs;
client routing and preference controls activate only where configured. Shared
`site-preferences.js`, `status-response.js`, `status-dashboard.js` and
`command-palette.js` separate behavior from site commands, labels and controls.
Status/palette requests abort on page departure; optional engines do not add UI.
Cleaning's `CommandPalette.astro` supplies eleven local page/anchor destinations to
the unchanged shared palette engine. A visible header Quick links button and
Ctrl/Cmd+K open the native dialog on every layout page. Search, arrow selection,
Enter, Tab containment, Escape and return-to-opener focus use the shared engine.
The customer commands navigate only; they do not enable developer commands,
submit the quote form, request private status, or store/send the search query.
Site styles provide the responsive light/dark dialog and touch controls.
`src/navigation-link.ts` supplies active-route semantics, and
`src/styles/accessibility.css` owns reset, focus, skip-link and reduced-motion
mechanics with local palette/layout tokens.

Each Services add-on uses its own native details/summary disclosure with a
corresponding description card. The summary shows the star, emoji and title;
an empty decorative chevron sits at the far right, pointing down while closed
and up while open. CSS follows the native details open state, without extra
controls or spoken text. The expanded card contains only the description,
without repeating the title.
Its decorative star rotates counterclockwise on
opening and reverses on closing; reduced-motion preferences suppress animation.
The catalog supplies the available choices consistently to Services, Quote and API.

The Pricing page pairs that same add-on catalog with owner-supplied per-unit
starting rates. These are guides, not fixed totals: home size, condition and
specific needs determine the final price, confirmed before the appointment.
Services explains the work and preparation requirements; Quote collects selected
add-ons without calculating a price or confirming a booking. The homepage links
to the add-on pricing section instead of repeating the rate list.

`scripts/reference-history.mjs` owns read-only all-ref history comparison,
including root and first-parent digests with replacement refs and lazy fetching
disabled. The compare-reference-history and compare-cassi-history CLI adapters
preserve their site-specific output filenames.

## October 14 CSP and reporting disposition

CBC-08 retains the current enforced policy while stricter nonce/hash CSP is
deferred. [Cloudflare supports Turnstile with nonce-based strict-dynamic](https://developers.cloudflare.com/turnstile/reference/content-security-policy/),
but [strict-dynamic ignores host allowlists and changes parser-inserted script trust](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/script-src).
This site's parser-blocking canvas boundary and external form/navigation scripts
need a complete trusted-root/nonce mapping, cache design and real-widget/browser
acceptance before replacement. Adding the keyword alone would not establish those
guarantees. The existing object/frame/form/resource restrictions remain enforced.
This is a compatibility disposition, not a claim that stricter CSP was implemented
or that an injection defect exists.

Cloudflare Web Analytics is owner-approved on both sites: `script-src` allows
`https://static.cloudflareinsights.com` for the beacon Cloudflare's edge injects (it
carries Subresource Integrity), and the beacon reports to the same origin's
`/cdn-cgi/rum`, already allowed by `connect-src 'self'`. Integrity requires exactly
that host and rejects any other script host.

CBC-09 defers a CSP report collector: no operated destination, retention policy or
private failure-alert ownership has been provisioned. A collector would receive
untrusted URLs and potentially sensitive samples. Before enabling one, require an
explicit operator/destination, bounded body/rates, URL/query/sample redaction,
limited retention and actionable synthetic non-production evidence. No new
unmonitored endpoint or report-sample collection is introduced. Reopen this
hardening decision when those prerequisites are supplied; this deferral does not
block the existing protected release process.

## Validated publication

The shared preparation script runs the locked install, pinned write formatter,
and complete preflight before recording a source fingerprint in Git metadata.
Fingerprinting includes new/deleted files, content, executable modes and symlink
identities, excluding ignored generated outputs. Verification compares current
source and optionally a fetched full commit SHA to that validated snapshot.
Failed preparation clears older passing evidence; concurrent edits fail closed.
This local receipt is not an attestation or a CI/deployment approval mechanism.
Existing protected browser and exact-main release checks remain authoritative.
