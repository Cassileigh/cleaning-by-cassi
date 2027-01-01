# Cleaning by Cassi — current state

Updated January 1, 2027. The September 30 consolidation remains the sole current findings register.
Read AGENTS.md, QUALITY.md, [contract](quote-security-contract.md) and
[operations](release-runbook.md); historical prose is not current release approval.

## January 1 Apple client names — deployed

One-time and repeating Apple visits use the client name after the calendar label.
The original title still identifies the event. Existing profiles and Apple events
stay unchanged. See the [calendar contract](quote-security-contract.md#private-calendar).

[PR #218](https://github.com/Cassileigh/cleaning-by-cassi/pull/218) shipped as
`ac495245456a6aaf69a47cc0c3db78fbb48457de`. All five main checks and the code
scanning gate passed. The initial Workers Build reported failure. The
[approval workflow](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/53210058929)
started a new build. Both hostnames served the approved revision and
[Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/53208601746)
and [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/53210323387)
passed. Private checks used synthetic visits. Live calendar verification remains open.

## January 1 Apple client review — deployed

The private dashboard and Clients flag upcoming Apple visits missing a client or a
clear dollar amount. Owners can review a prefilled profile from one event. Apple
details stay read-only and do not record income. See the [calendar contract](quote-security-contract.md#private-calendar).
The opt-in reader is shared with AlienX. Both repos pin `ws` to 8.23.4 after the
audit flagged 8.23.1.

[PR #215](https://github.com/Cassileigh/cleaning-by-cassi/pull/215) shipped as
`754b8e75df7cfb76ea876bef3e3a14dff464c7fd`. All five main checks, the code
scanning gate, release approval and Workers Build passed. Both hostnames served
that revision. [Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/53152440715)
and [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/53153614984)
passed. The first PR WebKit run timed out during planner photo resizing. All 166
tests passed on the unchanged rerun. Private checks used synthetic visits.
Verification with Cassi’s own calendar remains open.

## December 27 keyboard scrolling — candidate

Cleaning by Cassi's `main` Safari run for PR #212 failed one of 165 WebKit tests: Tab focused the
quote button, but the page never scrolled to it. The shared `accessibility.css` glided to each
control, and a new test shows a focused control still off screen right after Tab. The likely cause
is Safari dropping a glide when the next Tab comes quickly; that part is not proven, as it
happened once. While the keyboard is in use both sites now go straight to the control. Mouse and
touch keep the smooth scroll.

## December 27 private page test time and `cf` 1.4.0 — not released

[PR #212](https://github.com/Cassileigh/cleaning-by-cassi/pull/212) merged as
`f9cfc10696961fb3086c36ba0546d6b58b411d37`; its `main` Safari run failed, see above, so production
kept `1faeee6`. It releases with the fix.

The first `main` Safari run for PR #211 failed because one WebKit test scans 15 private pages in
its 30 seconds; a slow Mac reached the last page as time ran out. It is now three tests of five
pages, with every page, width and color scheme kept. `cf` 1.4.0 replaces 1.3.0 (Dependabot #205);
the release notes change no deploy command used here. Paired with AlienX.

## December 27 Deploy Hook builds — verified

[PR #211](https://github.com/Cassileigh/cleaning-by-cassi/pull/211) merged as
`1faeee60d055f936aba962e38ae5414e40951ad8`. Its PR Safari job waited 15 minutes for an Intel Mac
and was retried once; its `main` Safari job ran out of test time, see above, and was retried
once. The push build timed out, and the Deploy Hook build released it with no one stepping in.
Main workflows, Smoke, Integrity and `/api/release` on both hostnames passed.

AlienX's first late approval started a build through its Deploy Hook, which then stopped before
building: Cloudflare names a branch but no commit for a hook build, and `write-release.mjs`
required one. `buildRevision` in `scripts/verify-ci.mjs` now uses the checked-out commit in that
one case. The gate still requires it to be the newest approved `main`; the offline deploy
rehearsal covers approved, missing, stale and wrong-branch hook builds.

## December 27 Safari on Intel Macs — verified

[PR #210](https://github.com/Cassileigh/cleaning-by-cassi/pull/210) merged as
`b5fc12ff6442dfcfaf6d35d5921d8f3585e88c9c`. Main workflows, Smoke, Integrity and `/api/release`
on both hostnames passed; Safari got a Mac at once and no build was retried.

Half of the Safari attempts from December 23 to 27 on both sites never got a machine. GitHub
reported capacity limits for Apple silicon Macs only, so Safari and Browser Diagnostics now use
`macos-15-intel`. `macos-26-intel` was tried first and could not open Safari. The required check
is unchanged. 42 of the last 50 failed
Workers Builds on both sites were the 12-minute approval wait, not a build error. The owner
saved both deploy hooks on December 27.

## December 27 one menu for the private pages — verified

[PR #209](https://github.com/Cassileigh/cleaning-by-cassi/pull/209) merged as
`f7829f76f87d49f03d82502fd5f1bb7c69f773cd`. Main workflows, Smoke, Integrity and `/api/release`
on both hostnames passed, and signed-out visitors are sent to `/account`. The first Workers
Build reached the 12-minute CI wait and was retried once after approval.

The owner reported that moving around the private pages was a maze: nine different menus, none on
the booking form. They now share one menu, the same tabs in each section and one Back link that
names where it goes, following the AlienX Orders admin. Checked in Chromium at 320, 390 and
1280 px; not yet tried on a real phone.

## December 27 private quote requests and gas price — verified

Released with the menu in PR #209.

Migration `0013_quote_requests` keeps a private 60-day copy of each accepted quote request.
`/clients/quotes` shows it to owners with days that would fit, and fills in a new profile they
check and save. The Money page and schedule assistant start from the weekly Midwest gas average,
which an owner can type over. Tested with synthetic records only; no real request has used it.

## December 27 automatic release after approval — verified

[PR #207](https://github.com/Cassileigh/cleaning-by-cassi/pull/207) merged as
`e15a087b94f5142f8616f2dea02eb8b39d9d8ebe`. Main workflows, Smoke, Integrity and `/api/release`
on both hostnames passed.

A release whose approval outlasts Cloudflare's 12-minute wait now starts its own build
through a Deploy Hook (`scripts/release-build.mjs`); the gate is unchanged. It stays off until
the owner saves the GitHub Actions secret `CLOUDFLARE_DEPLOY_HOOK`, so it is untested against
Cloudflare. A push Smoke run waits up to 45 minutes instead of 15, which ends the false alerts
from slow Safari queues. The shared `src/gas-price-engine.ts` reads the
free weekly Midwest average from the U.S. Energy Information Administration; no page uses it
yet. The daily schedule also runs `src/daily-upkeep.ts`; nothing uses it yet.

## December 27 dependency updates — verified

[PR #204](https://github.com/Cassileigh/cleaning-by-cassi/pull/204) merged as
`d7ee653489f2076e895bb179b9fe40fb25495a17`. Its own `main` Safari run got no Mac, so it was never
released alone; it went live as part of `e15a087`, whose checks all passed.

Astro 7.5.3 and `@simplewebauthn/server` 14.2.1 (runtime); Playwright 1.66.1, `cf` 1.3.0 and
Lighthouse 13.9.1 (tools). The passkey engine names its own key types, so 14.2.0's new default
does not apply. Combines Dependabot #194 and #195, and pairs with the same AlienX update.
#195's Safari job was cancelled with no Mac runner, so it proved nothing about 1.66.1.

## December 27 year report — verified

[PR #203](https://github.com/Cassileigh/cleaning-by-cassi/pull/203) merged as
`333d089a2ec5b54d1d3532980acd98d9a98dc41a`. Main workflows, Smoke, Integrity and `/api/release`
on both hostnames passed. The page and its download send signed-out visitors to `/account`.
The first head failed Safari: the link's `download` attribute saved the sign-in page as a file.
The attribute was removed and a signed-out browser test added.

`/business/report` totals a year by month and by client from completed visits and actual
records, keeps recorded and estimated miles apart, and downloads the year's records as a
spreadsheet file. No database change. Tested with synthetic records only.

## December 27 best days for a new client — verified

[PR #202](https://github.com/Cassileigh/cleaning-by-cassi/pull/202) merged as
`f9b1b2ab95a58867c9f818533f1dcfe1b9d66501`. Main workflows, Smoke, Integrity and `/api/release`
on both hostnames passed, and signed-out visitors are sent to `/account`.

`/calendar/new-client` takes a ZIP code or town, a duration and a repeat, and ranks weekdays and
times over the next eight weeks by the driving they add. A chosen day carries into the new
profile and then the booking form. No database change. Tested with synthetic calendars only.

## December 27 drag to reschedule — verified

[PR #200](https://github.com/Cassileigh/cleaning-by-cassi/pull/200) merged as
`5a5f894fbe44f0ad124af7a2e1e43f861ff3372b`. The first Workers Build reached the 12-minute CI
wait and was retried once after approval. The first Smoke run failed while the earlier release
was still served; its re-run, Integrity and `/api/release` on both hostnames passed.

A visit can be dragged to another day on the month or week, or moved with Move in the week.
Either way opens the booking form already checked for clashes; nothing changes until Save.
Moving a client who always keeps their weekday now warns first. Also fixed: checking one visit
of a repeating booking and then choosing "This and later visits" ended the repeat, because the
form came back set to "Just once". No production visit was affected; none were booked yet.
Not yet tried by hand on a real iPhone or iPad.

## December 27 client payments — verified

[PR #198](https://github.com/Cassileigh/cleaning-by-cassi/pull/198) merged as
`0ff849d572cfc50dea712dee9213e361e0205cc9`. The first Workers Build reached the 12-minute CI
wait and was retried once after approval. The first Smoke run failed while the earlier release
was still served; its re-run, Integrity and `/api/release` on both hostnames passed. Not yet
used with real clients.

A money or mileage record can belong to a client. A client's profile shows completed visits at
each booking's price, payments received, and what is still owed or paid ahead. "Record a
payment" starts from the amount owed. Deleting a record now asks first, and the server refuses
a delete without that answer. Migration `0012_client_payments.sql` is applied to production
(see the runbook for the bookmark).

## December 27 month planner release — verified

[PR #196](https://github.com/Cassileigh/cleaning-by-cassi/pull/196) merged as
`8ccac59040db8c37dd4b1b1c4c0974ab7eba0af6` and carries the next three sections. Safari got no
Mac twice on `main` and passed on the third run. The first Workers Build reached the
12-minute CI wait and was retried once after approval. The first Smoke run failed because
the site still served the earlier release; its re-run, Integrity and `/api/release` on both
hostnames passed. Signed-out visits to the new pages go to `/account` on both hostnames.
Not yet used with real clients or a real planner photo.

## December 27 regular clients from Apple — verified

`/calendar/regulars` finds repeating events on the connected Apple calendar and adds each one
as a client with a repeating cleaning after an owner reviews it. `/calendar/assistant` lists
who always stays on their weekday, with a button to promise or release it. Addresses without
a ZIP code now use their Wisconsin town for drive estimates. The profile form's two middle
flexibility choices had been described the wrong way round; no profile existed yet.
Changes made here are not sent to Apple, so a moved client also needs changing there.

## December 27 planner photo reader — verified

The reader now uses Gemma 4 and is switched on. Phone photos are made smaller on the device
first, and an exact client name brings in that profile. See the release runbook for the one
synthetic test done. No real planner has been read yet.

## December 27 whole-month driving plan — verified

`/calendar/assistant` now plans every client's repeating visits together over the next four
whole weeks: driving, miles and optional gas cost now against the plan, then each change to
approve. It moves one client or trades two, and saves only what the owner approves. Drives
are ZIP estimates. It is a bounded search, so a better plan can exist. Not yet used with
real clients; the production calendar was empty when this was written.

## December 27 business dashboard — verified

[PR #193](https://github.com/Cassileigh/cleaning-by-cassi/pull/193) merged as
`7bdc04f0baeb4b6db927a53ee0d30ffc94e56ec1`. Smoke passed and both hostnames served it; its
signed-out redirects and Integrity were confirmed with the next release, `8ccac59`.

The first full preparation passed 382 of 383 tests but failed the existing busy-year
calendar-reader budget at 1.23 seconds (limit 1 second). The failed log is retained.
The paired reader now reuses matching recurrence expansions within one read; dates
added/excluded by one event remain independent. The isolated reader suite passed
after this code change with the original budget; final full checks remain required.

The next preparation passed all 384 regression tests and the build, then type checking
found eight new pages using an unsupported `team` layout prop. They now use the current
`manifest="/team.webmanifest"` contract; browser checks assert the private app manifest.
That failed preparation is retained; the corrected candidate requires fresh preparation.

Coordination: [#188](https://github.com/Cassileigh/cleaning-by-cassi/issues/188).
Baseline `dc4c015322dd7e9466ca7e218f480ad5b978845c` includes concurrent push work;
named local stashes preserve the earlier candidate. Existing owner sign-in,
passkeys, D1, Apple events, Central dates and quote protections are reused.

Adds a private dashboard, stable client profiles/preferences, a week view, personal
time ranges, completion, monthly recurring-pattern comparisons, planned/actual
money and mileage records, and a private fuel calculator. Bookings keep contact/rate
snapshots. Names never auto-link records. Nested overlaps are detected. Shorter-order
suggestions leave Apple events fixed and are suppressed on days with personal blocks.

The owner chose Cloudflare storage and AI. Bounded photo extraction creates strict,
owner-reviewed drafts, never bookings. No photo is stored here. Drafts expire after
24 hours; physical cleanup occurs on the next successful import. Each row is claimed
atomically with its final booking. Model output cannot invoke tools or take actions.

Review before release found and fixed: linking a client to an existing booking kept a $0
rate; a link could not be removed; correcting a completed visit in a repeating series lost
its completed mark; the new privacy wording sat under "Questions or corrections"; and the
dashboard offered the photo reader while it is off. Regression tests cover the first three.

Migrations `0007`–`0010` are applied to production (see the runbook for the bookmark). No
account, model, real client data, photo, quote, email or push was changed or sent. AI was
off in this release; the photo reader section above records how it was switched on.
The two-attempt daily cap cannot guarantee account-wide zero AI charges. Human
acceptance remains pending.

Drag-and-drop, quote conversion and street-level routing are not implemented. Booking changes use
the review form. Travel is explicitly ZIP-based. The one-client comparison checks a
month, then 90 days in the booking form. Neither it nor the four-week plan can certify the
best possible schedule or actual savings without road routes.
The optional shared AI declaration is paired with AlienX
[#249](https://github.com/AlienX420710/alienx-smarthome/issues/249); AlienX has no
planner flag, new AI binding, calendar or client access. Both releases remain separate.

## December 24 push alerts Apple accepts — verified

[PR #190](https://github.com/Cassileigh/cleaning-by-cassi/pull/190) merged as
`dc4c015322dd7e9466ca7e218f480ad5b978845c`. Its first main Safari job got no Mac and passed
on a re-run; the first Workers Build reached the 12-minute CI wait and was retried once after
approval. Smoke, Integrity and `/api/release` on both hostnames passed. It removes the
optional `Topic` header, the likely cause of an Apple refusal seen in a sister project, and
logs Apple's one-word reason. Not yet confirmed with a real quote.

## December 24 quote alerts — verified

[PR #189](https://github.com/Cassileigh/cleaning-by-cassi/pull/189) merged as
`e642e253e531885238f6787cc371a27d0808ea03`; Smoke, Integrity, release approval and
`/api/release` on both hostnames passed. The owner approved the `WEB_PUSH_KEYS` secret,
saved the same day; its private half was never displayed.

Owners can turn on a push notification for new quote requests, per device, on `/account`.
It says only that a quote arrived. Migration `0006_push.sql` (one empty table) is applied;
Time Travel bookmark before it:
`0000000e-00000000-0000514b-6db44b856da1f002d6077e6c1f9528df`. The section stays hidden
until the `WEB_PUSH_KEYS` secret exists. The account and calendar pages now install as
"Cassi Calendar", which iPhone needs for notifications. Not yet tried on a real phone.
Customer accounts wait for the owner's go-ahead. Adoption: the push engine, browser
script, worker and their tests are shared; records, wording and keys are site-only.

## December 24 Quick links answers questions — verified

[PR #186](https://github.com/Cassileigh/cleaning-by-cassi/pull/186) merged as
`989abb68a6bdb0669427fb9cb37169e19af9981e`. The first Workers Build stopped waiting for
Safari, so its log was read and it was retried once after approval. Both hosts then served
the revision, and Smoke and Integrity passed. Seven customer questions were tried live at
desktop and phone sizes: six found the right page and "are you insured" pointed to Cassi.

Checking the live menu found that "how much does it cost" returned nothing, because every
typed word had to match. The shared search now skips words that only shape a question, and
a plural finds its singular. Site-only: more search words, all taken from what the pages
already say, including every community on the service map, now one list in `src/consts.ts`.
A search with no answer points to Cassi's contact details. The site says nothing about
insurance, supplies or ovens, so those searches still find no page.

## December 24 shared command palette — verified

[PR #182](https://github.com/Cassileigh/cleaning-by-cassi/pull/182) merged as
`57691630ed1ef9cc5f332e7e0bc904c51ce93bb9`. Two main Safari runs were cancelled because
GitHub had no Mac runner; the third passed. The first Workers Build had stopped waiting, so
its log was read and it was retried once after approval. Both hosts then served the
revision, Smoke and Integrity passed, and all 12 shortcuts opened the right page live.

AlienX rebuilt its command palette around effects that act on the page. The engine
`public/command-palette.js` is shared, so Quick links runs the same bytes: results are now
ranked, names before keywords, and every word has to match. Its commands, words and look
are unchanged. `public/page-effects.js`, `page-level.js` and `page-scenes.js` are carried
but never downloaded here, because this site configures no effects. The point field, also
unused here, now replaces a canvas that lost its graphics chip. Adoption: adapted.

## December 24 shared point field — unused here

AlienX redesigned its Home and Start a project pages. The engines
`public/point-field.js` and `public/tile-shuffle.js` and their test are shared, so this
site carries the same bytes; no page here loads them. The shared confirmation test now
picks AlienX's project type from buttons. Adoption: adapted.

## December 24 Face ID — verified

Owner request. `/account` can add and use passkeys: Face ID, fingerprint or a device PIN.
`src/passkey-engine.ts` and `public/passkey-engine.js` are shared engines, so AlienX
carries the same files and `@simplewebauthn/server` version without using them yet.
Migration `0005_passkeys.sql` adds two empty tables before merge.

The Lighthouse workflow now reads system fonts before measuring. On Cleaning by Cassi
[PR #178](https://github.com/Cassileigh/cleaning-by-cassi/pull/178) the first homepage
sample scored 0.84 (minimum 0.85): its trace shows one 509 ms layout with 17 ms of CPU,
so 490 ms was waiting. Locally, unread fonts slowed that layout from about 58 to 74 ms and
reading them first removed the difference. The disk wait on the runner is therefore the
likely cause, not a proven one. Budgets, sample count and retry rules are unchanged.
[PR #179](https://github.com/Cassileigh/cleaning-by-cassi/pull/179) merged as
`afae0f1ed17ae8fe59ccc4678794e9fcc06e8c19`; Smoke and Integrity passed and both hosts
served it. A real Face ID sign-in awaits an owner.

## December 24 home base — verified

Owner request: use the starting place the site already names. The planner now starts and
ends each day at Stone Toad in Menasha, the landmark printed on `service-area-map.webp`,
unless an owner picks another ZIP code. Its position is about three miles from the center
of its ZIP code, so the landmark itself is used.
Adoption: site-only. Released with PR #179.

## December 24 Apple calendar — verified

Owner approved reading an Apple calendar through a share link. `/calendar/apple` connects
one published iCloud calendar and its visits join the month, day plan and suggestions,
read-only. See the [contract](quote-security-contract.md#private-calendar). Migration
`0004_apple_calendar.sql` adds one empty table before merge. Adoption: the reader
`src/calendar-feed.ts`, its test and a corrected `cloudflare.config.ts` comment are shared
with a linked AlienX change; the page and storage are site-only. No real Apple calendar
has been read yet; that needs an owner's link. PR #176 merged as `986a684`; its build
timed out, so #179 delivered it.

## December 24 less driving — verified

Owner clarification: the planner exists to cut travel and time wasted in the car. Times
are now ranked by driving added to the whole day, shorter choices hold the save, the day
page suggests a shorter order, and a home ZIP code counts the trips from home and back.
Idle warnings start at one hour. The owner confirmed 8 AM to 6 PM as working hours and
approved reading an Apple calendar through a share link.
Migration `0003_planner.sql` adds one empty table before merge. Adoption: site-only.
[PR #175](https://github.com/Cassileigh/cleaning-by-cassi/pull/175) merged as
`ae2c468e847d4e01da2d1b5199008449b4a9aef4`; Smoke and Integrity passed and both hosts
served it.

## December 23 private calendar — verified

Owner request: a calendar for this site alone. Both owners can add, change, cancel and
repeat cleanings at `/calendar`. The day plan shows estimated drives between homes and
holds badly timed visits with better suggestions. See the
[contract](quote-security-contract.md#private-calendar). Production migration
`0002_calendar.sql` adds two empty tables and is applied before merge. Reading Apple
Calendar, customer accounts and Home Assistant are not built. The owner dropped the
supply list idea. Adoption: site-only.
[PR #173](https://github.com/Cassileigh/cleaning-by-cassi/pull/173) merged as
`95e840550221e5b06f16e228175d4e11506f48cd`. Its first build timed out while Safari
waited for a Mac; after approval one retry deployed it. Smoke and Integrity passed, both
hosts served the revision, and signed-out calendar pages went to sign-in.

## December 23 account sign-in — verified

Owner request: a login built into this site, starting with the two owners, then a
calendar, customer accounts and Home Assistant. `/account` signs in with an emailed
code and lists signed-in devices. It is linked from the footer and Quick links. See the
[sign-in chain](quote-security-contract.md#account-sign-in-chain). The production
database exists, migration `0001_accounts.sql` is applied and the two owners are in it.
Passkeys and customer accounts are not built. Adoption: site-only.
PR #171 merged as `85ff2b1e7166ad83b3e6b34b1ad01effd179ecc6` and is live on both hosts
with Smoke and Integrity passing. A real emailed sign-in awaits an owner.

## December 23 shared connection setting — merged, not separately released

[PR #169](https://github.com/Cassileigh/cleaning-by-cassi/pull/169) carried shared
settings used only by AlienX and merged as `56799e6bd2a9de6767410e6b734e1eb61995f97e`
after five exact-head checks and 331 local Chromium tests. No page changed. On main,
Safari repeatedly had no macOS runner (no steps ran), so that revision was not approved
or deployed; the sign-in release above includes it.

## December 23 problem and security reporting — verified

Owner request: clearer ways to report a problem. The repository has a problem form, an
issue chooser with a private security link, `SECURITY.md` and
`/.well-known/security.txt` (expires December 22, 2027; renew before then). The
security contact is the address the website publishes, confirmed by the owner. No page
changed. The optional D1 binding, uptime reader, drawing script and tests are
byte-identical to the paired
[AlienX #227](https://github.com/AlienX420710/alienx-smarthome/pull/227) and unused
here; no database is configured. Adoption: adapted.

[PR #165](https://github.com/Cassileigh/cleaning-by-cassi/pull/165) head
`4b00c73d665b06ba206a76c47e4047e7b96e2af1` passed all five exact-head checks and
merged as `d3b1ae35e0dce844cbca50289447208429ab7fc0`. All 331 local Chromium tests
passed on the same bytes. On main every push workflow passed first time,
`cleaning-ci-approved-main` named the merged SHA, the Workers Build succeeded, and
[Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/51354993039) and
[post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/51357492496)
passed. Both hostnames returned that revision, and the apex served `security.txt` as
plain text with the corrected contact.

## December 23 quiet site status page — verified

Owner request: a very subtle status page in this site's own style. `/status` renders
four plain lines from the existing readiness check and one short CSS cleaning scene
that plays once. It is linked from the footer and Quick links, not the header. The
shared `public/live-signal.js` engine is byte-identical to the paired
[AlienX #222](https://github.com/AlienX420710/alienx-smarthome/pull/222) and is not
loaded by any page here. Adoption: adapted.

[PR #162](https://github.com/Cassileigh/cleaning-by-cassi/pull/162) head
`5c0f52495decfbd1029ee8431dcd59b35e19c179` passed all five exact-head checks and
merged as `1daf23cce3b37c7885a089a74759d0746dbd8242`. All 331 local Chromium tests
passed on the same bytes. The non-required Isolated WebKit load diagnostics job was
cancelled with no macOS runner and no steps, so it did not run. On main the first
Workers Build timed out waiting for Safari ("deployment blocked") and Smoke timed out
waiting for the revision. Safari then passed, `cleaning-ci-approved-main` named the
merged SHA, one retry of that exact build deployed it, and the
[Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/51254420859)
re-run and
[post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/51257200676)
passed. Both hostnames returned that revision. Live Chromium at 1280px light and
390px dark showed all four lines ready, no sideways overflow and no animation still
running after 5.6 seconds. The edge-injected inline script block recorded below
remains, on this page as on the others.

## December 22 Cloudflare Web Analytics CSP allowance — verified

Owner decision (December 22): allow Cloudflare Web Analytics on both sites rather
than disable it. Cloudflare's edge injects its beacon from
`static.cloudflareinsights.com` for browser requests, and `script-src` had blocked
it. The shared `src/security.ts` header policy, `astro.config.mjs` generated policy
and `scripts/integrity-contract.mjs` now allow and require exactly that host; the
beacon reports to the same origin's `/cdn-cgi/rum` under the existing
`connect-src 'self'`, so no other directive changed. A local Chromium run with the
injected tag added loaded the beacon with its integrity hash and no CSP violation.

[PR #159](https://github.com/Cassileigh/cleaning-by-cassi/pull/159) head
`d2b06da9e954b3866656b53425c3daf969216125` passed all five exact-head checks and
merged as `1ec219ffb84c011e33142c5aaece237a00974b42`, linked with
[AlienX #206](https://github.com/AlienX420710/alienx-smarthome/pull/206). GitHub
lacked macOS capacity, so several Safari attempts on the head and on main were
cancelled with no runner and no steps run. The first Workers Build therefore
failed closed ("Timed out waiting for required CI; deployment blocked") and Smoke
failed with it. Once Safari ran and passed, `cleaning-ci-approved-main` named that
SHA, the build was retried once and succeeded, and
[Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/51064551001) and
[post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/51080373613)
passed. Both production hostnames returned that exact revision. Live Chromium on
both hostnames loaded the edge-injected beacon (200) and its report to
`/cdn-cgi/rum` was accepted (204).

The same check logged one separate CSP block: the edge also injects an inline
`__CF$cv$params` bot-check script, absent on AlienX. It is not in this
repository, its content changes per request so it cannot be hashed, and allowing it
would need `'unsafe-inline'`, so the policy keeps blocking it. The zone's Bot Fight
Mode and JavaScript detections read as off; what turns the injection on is not
established.

## December 22 shared particle field engine — verified

Adopts AlienX's holiday hero cube engine as shared engineering. The new
`public/particle-field.js` engine, its unit test and the shared peer-list
entries are byte-identical to AlienX. This site does not load the engine, so
its pages, quote fields, recipients and credentials are unchanged. Locally the
unit test passed and `verify:peer` passed in both directions with complete
inventories and no pending extraction.

[PR #156](https://github.com/Cassileigh/cleaning-by-cassi/pull/156) head
`bc4ddbb920291122c8d05256bf7606bba314f3e2` merged as
`6b38e70e811649efc8248ce8cb5f12fb377f5000`, linked with
[AlienX #204](https://github.com/AlienX420710/alienx-smarthome/pull/204). Its first
exact-head Lighthouse run failed one sample: homepage sample 1 scored performance
0.79 (minimum 0.85) with 709 ms total blocking time, against 0.98/0.97 and 0 ms in
samples 2 and 3 on identical page bytes. Following the PR #151 precedent, this was
recorded on the PR before one re-measurement, which scored the homepage
0.97/0.97/0.97; all five exact-head checks then passed. On main, Safari got no
macOS runner (cancelled with no steps), so the first Workers Build timed out
waiting for approval and the first Smoke timed out waiting for the revision. The
Safari re-run passed, `cleaning-ci-approved-main` then named the merged SHA, one
retry of that exact build succeeded, and the re-run
[Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50969162751)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50973726205)
passed. Both production hostnames returned that exact revision. Cloudflare also
injects its Web Analytics beacon at the edge for browser requests here, and
`script-src` blocks it; see the AlienX December 22 entry.

## December 18 HSTS preload and TypeScript 7 type check — verified

Both owner-approved. Both zones already sent `max-age=31536000; includeSubDomains;
preload` from Cloudflare's edge HSTS setting, with Always Use HTTPS on and a 301
from HTTP to HTTPS on the apex and www; hstspreload.org's eligibility check
returned no errors or warnings. All web hostnames in both zones are Cloudflare-proxied HTTPS; this zone serves
only the apex and www. alienxsmarthome.com and cleaningbycassi.com
were submitted on December 18 and both report `pending`; browser-list inclusion is
not yet evidence. The Worker header, `public/_headers` and the integrity contract
now include `preload`, so the directive no longer depends only on the dashboard
setting.

TypeScript 7.1.2 has no classic compiler API (its `typescript` entry exports only
the version), which `@astrojs/check` 0.9.12 (peer `^5 || ^6`) and the transpiling
tests require. `typescript` stays 6.0.3, and the exactly pinned `typescript7` alias
now runs `tsc --noEmit`. Locally it checked the same 121 project files as 6.0.3
with 0 errors in both repositories and reported a deliberately planted type error.
Paired with AlienX #202.

[PR #151](https://github.com/Cassileigh/cleaning-by-cassi/pull/151) head
`4a1c0b318b609c35b10b2fc6ce6efae8383a060c` passed all five exact-head checks and
merged as `801671e281bf21a532d62751206d914ff74bb8fd`. A GitHub outage around 20:07
UTC failed Responsive, Accessibility, Lighthouse and CodeQL `Analyze (actions)` at
checkout, so no tests ran; Responsive needed a second re-run after its first also
hit the outage. The first Lighthouse measurement then failed one sample: homepage
sample 1 scored performance 0.79 (minimum 0.85) with 758 ms total blocking time.
Its diagnostics showed a single 2,459 ms Style & Layout stall, against about 190 ms
in samples 2 and 3 on identical bytes. The PR changed no CSS, markup or client
script, and a local run of the gate passed. The failure was recorded on the PR
before one re-measurement, which scored the homepage 0.97/0.98/0.97. The
default-setup CodeQL run cannot be retried through the API and is not a required
check. On main, Safari got no macOS runner once, then passed. The first production
build (`ba3ffa84`) failed closed on the approval timeout; its single retry,
`f02f8fdf`, logged `CI approved main 801671e…` and deployed version `90056310` with
both crons. Push and scheduled Smoke failed before the deploy and passed on re-run
(Operator Alerts #152 and #153 closed). A scheduled Smoke event cancelled the
Smoke-triggered Integrity run through its concurrency group, so Integrity ran
manually on `main` (run 50389169080) and passed. Both hostnames serve
`/api/release` revision `801671e` with `Strict-Transport-Security:
max-age=31536000; includeSubDomains; preload`.

## December 18 Cloudflare adapter 15 migration — verified

Adopts the paired AlienX migration: the byte-identical shared
`cloudflare.config.ts`, deploy-target guard, tests and workflows, with this site's
name, domains and `QUOTE_RATE_LIMITER` (namespace 2107100912) in the `worker`
section of `engineering.config.json`. `wrangler.json` and the Wrangler dependency
are removed and `cf` 1.2.0 is pinned. Locally, `npm run check` passed, the
`cf deploy --prebuilt --dry-run` bindings matched production (IMAGES,
QUOTE_RATE_LIMITER, ASSETS, TURNSTILE_HOSTNAMES), the built config kept both
domains and crons, and the responsive and accessibility suites passed 304/304.
Quote fields, recipients and credentials are unchanged; no quote was submitted.
Supersedes Dependabot #140, which was closed.

[PR #147](https://github.com/Cassileigh/cleaning-by-cassi/pull/147) head
`6d638eea7b277ad215bd3a42c5f471bbc39df015` passed all five exact-head checks and
merged as `b048b3d89ea8f4f13edb29b080eb6292d9f86925`. On main, Quality,
Responsive, Accessibility and Lighthouse passed; Safari was cancelled three times
without running because no macOS runner was acquired, then passed on the fourth
attempt, after which Release Approval moved `cleaning-ci-approved-main` to the merge
SHA. The first production build (`9115bd0c`) failed closed before deploying: it
timed out waiting for that approval. Its single retry, build `dbb9dffb`, logged
`CI approved main b048b3d…`, verified the deploy target and ran `cf deploy`,
keeping both crons and the same bindings (version `8438d4e3`). The push Production
Smoke run (re-run after the deploy) and Production Integrity passed; both hostnames
serve `/api/release` revision `b048b3d`. Operator Alerts #148 and #149 recorded
the pre-deploy Smoke failures and were closed with that evidence.

## December 18 Playwright 1.66.0 test tooling — verified

Adopts the paired AlienX change: `@playwright/test` moves from 1.65.2 to 1.66.0
(test-only). Dependabot #141 with exactly this lock change passed all five
exact-head checks, including Safari / WebKit. 1.66.1 stays excluded because its
single AlienX Safari run failed the contact keyboard test; that root cause is
unresolved and recorded in AlienX. Quote fields, recipients and credentials are
unchanged. Supersedes Dependabot #141, which was closed.

[PR #145](https://github.com/Cassileigh/cleaning-by-cassi/pull/145) head
`a528fd0a15b1c27baa07c63b21cab9c7ed510056` matched the prepared-source receipt,
passed all five exact-head checks including Safari / WebKit, and merged as
`4d89625bc6add59385229b8b3dad8ed1cbf672f7`, linked with
[AlienX #196](https://github.com/AlienX420710/alienx-smarthome/pull/196). All
resulting-main push checks passed and `cleaning-ci-approved-main` pointed to
that exact commit. Cloudflare Workers Build
`c5eba6eb-25e0-4ae8-a2aa-c6e1ca88d1ce` succeeded, followed by
[push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50236091212)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50236888258),
both successful. Three cache-busted reads from each production hostname returned
HTTP 200 and that exact revision. No quote was submitted.

## December 18 mobile navigation edge fade — verified

Adopts the paired AlienX change. The shared `public/navigation.js` and its unit
test are byte-identical to AlienX; the rail gains `data-overflow` edge tokens,
and this site's header styles fade only the clipped edges, removing the fade while
a rail link has keyboard focus. Local Chromium checks at 320 and 390px showed
`end` on home, `start` on the quote page and `start end` on pricing. Quote fields,
recipients and credentials are unchanged.

[PR #144](https://github.com/Cassileigh/cleaning-by-cassi/pull/144) head
`4d35a8eade4c0d4e3c1176a02c06d353ab1097e6` matched the prepared-source receipt,
passed all five exact-head checks and merged as
`05a3c88f30efbdf48ddd4c8742ffa846448f5b8c`, linked with
[AlienX #195](https://github.com/AlienX420710/alienx-smarthome/pull/195). All
resulting-main push checks passed and `cleaning-ci-approved-main` pointed to
that exact commit. Cloudflare Workers Build
`48fbdec1-6e70-4ba4-b3ff-d4d1f35e4ea5` succeeded, followed by
[push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50232239668)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50233211373),
both successful. Three cache-busted reads from each production hostname returned
HTTP 200 and that exact revision. Live Chromium at 390px showed `end` on home,
`start` on the quote page and `start end` on pricing. This verifies deployment
only; no quote was submitted.

## December 18 shared viewport activation engine — verified

Adopts the AlienX reason-card extraction as shared engineering. The new
`public/viewport-activation.js` engine, its unit test and the shared peer-list
entries are byte-identical to AlienX. This site does not load the engine, so
its pages, quote fields, recipients and credentials are unchanged. AlienX's
unclassified `AnimatedReasonCard.astro` previously stopped `verify:peer` in both
directions; with the extraction, both directions passed with complete inventories
and no pending extraction.

[PR #143](https://github.com/Cassileigh/cleaning-by-cassi/pull/143) head
`d61ddc4189a02eb30c2f1dcfcfb2cd643562dd19` passed all five exact-head checks
and merged as `5d64f8b8602ff63a72316905807da1cbe28a1739`, linked with
[AlienX #194](https://github.com/AlienX420710/alienx-smarthome/pull/194). All
resulting-main push checks passed and `cleaning-ci-approved-main` pointed to
that exact commit. Cloudflare Workers Build
`ec57929b-1f28-4983-ab1b-8d7c1a024704` succeeded, followed by
[push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50229245165)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50230267325),
both successful. Both production hostnames returned that exact revision. This
verifies deployment only; no quote was submitted.

## December 18 shared dependency audit repair — verified

Unchanged main `7af61f0e99f15415d1526349d09b69b8183e9bf4` failed the
mandatory all-severity audit on the same shared lock graph as AlienX: ws
(GHSA-37g9-w4hg-h9qr, high), semver (GHSA-rfgr-cjwv-66j6, moderate), three
css-what advisories (moderate) and minimatch (GHSA-3924-r96c-gp9w, low). Open
Dependabot PRs #134, #136, #137 and #138 failed Quality on this baseline; #131
is superseded. This candidate adopts the AlienX counterpart
[AlienX #190](https://github.com/AlienX420710/alienx-smarthome/pull/190):
latest same-major pins, actions/setup-node v7.2.0 and a scoped `svgo` override
to css-select 7.0.0 / css-what 8.1.0. It supersedes the ws/minimatch intent of
#135. Playwright stays at 1.65.2 because 1.66.1 failed the AlienX WebKit contact
keyboard test; the test was not weakened. AlienX's footer whitespace correction
does not apply here: this site's footer is a single text node. Site content,
quote fields, recipients and credentials are unchanged. `verify:peer` stopped in
both directions on AlienX's unclassified `src/components/AnimatedReasonCard.astro`;
shared pins, overrides, scripts, workflow pins and all 588 normalized lock entries
were compared directly and matched.

[PR #139](https://github.com/Cassileigh/cleaning-by-cassi/pull/139) head
`0ca461bf601fe78b128a89ab378308214c5d431f` matched the Node 22 prepared-source
receipt and passed all five exact-head checks, then merged as
`76f52494fa3e98839e9e8781697c4fe1149925f8`. All five resulting-main push
checks passed and `cleaning-ci-approved-main` pointed to that exact commit.
Cloudflare Workers Build `e99fabc9-2270-407e-9818-7a10129c4847` succeeded,
followed by [push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50224202597)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/50225030436),
both successful. Three cache-busted reads from each production hostname returned
HTTP 200 and that exact revision. Superseded PRs #131, #134, #135, #136, #137
and #138 were closed. No quote request or email was sent; this verifies
deployment, not a real quote journey, inbox receipt or physical-device acceptance.

## November 25 dependency and Safari release — verified

[PR #121](https://github.com/Cassileigh/cleaning-by-cassi/pull/121)
updated the shared production dependencies and made native Safari wait for DOM
and stylesheet readiness directly. Its merged main `41cf21d1bbfe3c0223636c052ce0fc5d9eebd7c3`
then failed the Safari test's separate animation-frame wait on `/quote-success`;
the Workers Build and push Smoke for that revision failed, so post-Smoke
Integrity did not run. Both public hosts continued to serve
`0c5e4ba74762b1a36362d50b2451243e3066a219`.
The Cloudflare provider log was unavailable here, so the build failure's cause
is not inferred from the Safari failure.

[PR #129](https://github.com/Cassileigh/cleaning-by-cassi/pull/129)
separated font readiness from animation-frame settling and added a bounded
fallback for WebDriver background tabs. Its AlienX counterpart is
[PR #180](https://github.com/AlienX420710/alienx-smarthome/pull/180).
The #129 head matched the Node 22 prepared-source receipt, passed the
all-severity audit with zero vulnerabilities and all five exact-head checks.
Merged main `db3a8404f72157cdc0ad303b51921de2f89ef5fc` passed all five push
checks; `cleaning-ci-approved-main` pointed to that exact commit. Cloudflare
Workers Build `fa702950-55a2-49ab-8323-701ce5b566e0` succeeded, followed by
[push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/45540338097)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/45541228281),
both successful. Three cache-busted reads from each production hostname returned
HTTP 200 and that exact revision. No real quote, inbox receipt or new physical-device
acceptance is claimed.

[PR #100](https://github.com/Cassileigh/cleaning-by-cassi/pull/100) reconciled
the pricing release record below with the command-palette evidence from #99.
Both sections preserve their independent production checks and acceptance limits.

## November 5 add-on disclosure arrows — verified release

[PR #117](https://github.com/Cassileigh/cleaning-by-cassi/pull/117) merged as
`dc53b0f3e49e6b05a353db7ee46a9ca5680bb786`, addressing
[issue #116](https://github.com/Cassileigh/cleaning-by-cassi/issues/116).
All twelve Services add-ons show a far-right decorative chevron: down while
closed, up while open. CSS follows native details state; the star animation,
emoji, title, descriptions and keyboard/touch controls remain intact.

Final native Node 22 preparation passed 244 tests, history/security scans,
build/type checks, Worker dry run and the all-severity audit with zero findings.
Fetched head `920e6fb336a788e5c243b71d08228fcb9603a87b` matched prepared
fingerprint `c8662f8af901374039dd6558b57deec20021b5a933f2924edd196e41122cb3bb`.
Twelve Services/confirmation cases passed in each pinned local Chromium and
WebKit browser. Arrow/layout checks passed at 320, 768 and 1440px in both themes;
representative captures were visually reviewed. All five exact-head PR gates and
all five resulting-main push gates passed on their first attempts, with fresh
Actions/JavaScript CodeQL and the resulting-main zero-open-alert policy.

The actual `cleaning-ci-approved-main` tag matched the exact merged revision.
Workers Build `32ea01b6-0f03-45ed-b615-160cb6e7b3db` succeeded at 15:31:29 UTC
(check `127343846636`).
[Initial push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/42053823253)
passed at 15:31:32 UTC, followed by automatic
[post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/42055859031)
at 15:32:12 UTC. Both hosts served the exact revision. TLS 1.0/1.1 were rejected
and TLS 1.2/1.3 accepted; CBC/static-RSA observations remain separate.
Read-only live review on apex at 320px/dark and www at 1440px/light confirmed all
twelve arrows, independent open/close behavior and zero write requests. Both live
captures were visually reviewed; no new physical-device acceptance is claimed.

The initial preparation failed its audit on eight existing findings (four
moderate/four high). The required repair uses the minimum fixed compatible
Puppeteer 25.13/Bidi/Zod graph, fast-uri 3.1.9, Undici 7.30.1 and scoped unifont
Undici 8.12.2, preserving direct pins and both Undici majors. Initial host DNS
failures interrupted the repaired install and peer Git access; normal access
recovered before successful final validation. Automatic approval review declined
updating the original Dependabot branch, so its proposal in
[PR #115](https://github.com/Cassileigh/cleaning-by-cassi/pull/115) was preserved
and the verified candidate used a separate feature branch. No forced incompatible
override, gate weakening or low-score retry was used.

AlienX [#170](https://github.com/AlienX420710/alienx-smarthome/pull/170) independently
verified its paired repair as `bcd5ddb8546586517e3d6cc9242a9ec90fe0ee78`.
The inherited shared confirmation test now follows AlienX's published removal of
its retired consent-checkbox step; Cleaning's quote form is unchanged. The
unmodified peer verifier passed 183 local / 177 peer files with no pending
extraction. Earlier failures and private acceptance limits remain below. No real
quote, inquiry or email was sent. This evidence-only closeout changes no runtime
or operator procedure.

## October 23 v1.0.0 release

At 21:31 UTC, main `c4479db0614ffd46d4eb7d9fd8e3ea3b0ca6907b` included the
documentation-only merges #99–#101, but both public hosts and the
`cleaning-ci-approved-main` tag still served the earlier verified application
revision `c8cc17eb9341e49ac07fb04bb72ca071fa0e375a`. No main-push quality
checks or Workers Build appeared for those merges. Scheduled
[Integrity alert #102](https://github.com/Cassileigh/cleaning-by-cassi/issues/102)
and [Smoke alert #103](https://github.com/Cassileigh/cleaning-by-cassi/issues/103)
are real revision-mismatch alerts: production had not reached `c4479db`.
GitHub Actions recovered during this period, but its earlier degradation is not
confirmed as the cause. [PR #104](https://github.com/Cassileigh/cleaning-by-cassi/pull/104)
merged as `d715b0a5d3ab395f3d578e137db3697a8ecd6e7d` and generated a fresh
main push. All five required checks and exact-revision approval passed. The
[initial Workers Build](https://dash.cloudflare.com/9f7b92e0ca70555ecc5be95474081f75/workers/services/view/cleaning-by-cassi/production/builds/7e4eac86-76d2-4248-a3cb-3ca4600b361d)
built successfully but timed out after twelve minutes waiting for that approval;
the two remaining browser checks finished about four minutes later. Its failure
and the intervening Smoke and Integrity failures remain historical evidence.

The unchanged, approved revision passed a
[Workers Build retry](https://dash.cloudflare.com/9f7b92e0ca70555ecc5be95474081f75/workers/services/view/cleaning-by-cassi/production/builds/41ba6d2c-a0e6-4218-8885-f0a98a94e92e)
at 00:11 UTC on October 23. Both public hosts served that exact revision. The
[push Smoke rerun](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39859606708)
passed at 00:13 UTC, and its automatic
[post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39876788848)
passed for both hosts at 00:13 UTC. Integrity rejected TLS 1.0/1.1 and accepted
TLS 1.2/1.3; CBC and static-RSA negotiation remain observed separately. The
[v1.0.0 release](https://github.com/Cassileigh/cleaning-by-cassi/releases/tag/v1.0.0)
tag points to `d715b0a5d3ab395f3d578e137db3697a8ecd6e7d`. The original
alerts [#102](https://github.com/Cassileigh/cleaning-by-cassi/issues/102),
[#103](https://github.com/Cassileigh/cleaning-by-cassi/issues/103),
[#105](https://github.com/Cassileigh/cleaning-by-cassi/issues/105),
[#106](https://github.com/Cassileigh/cleaning-by-cassi/issues/106) and
[#107](https://github.com/Cassileigh/cleaning-by-cassi/issues/107) closed after
the replacement checks, without treating their failed attempts as passing.
This automated release does not establish private-account, physical-device,
mailbox or owner business acceptance.

## October 21 command palette verified release

[PR #98](https://github.com/Cassileigh/cleaning-by-cassi/pull/98) merged as
`c8cc17eb9341e49ac07fb04bb72ca071fa0e375a`, addressing
[issue #97](https://github.com/Cassileigh/cleaning-by-cassi/issues/97).
The customer command palette started from Cleaning base
`ec7f24fc07129b204d637b96a8bdd184ca5f3af4`. AlienX main
`88996978e00997676346cd59dfa756564890df98` supplied the reference; the shared
palette and navigation engines remain unchanged. Cleaning supplies the branded
dialog, visible Quick links trigger and ten local page/anchor commands, including
quote requests, add-on prices and service areas. Search stays in browser memory;
opening/dismissing the palette preserves quote fields and sends no quote.
Nine palette cases passed with each pinned local Chromium and WebKit browser,
including six theme/viewport combinations with zero axe violations and preserved
quote fields. Chromium's keyboard/shared-engine checks also passed. Visual review
covered 320px dark and 1440px light. The header scroll test now establishes its
400px baseline explicitly before asserting that navigation preserves it; all four
affected WebKit cases passed in isolation after an earlier media/scroll timing
failure and a closed-browser interruption during overlapping runs. Shared-engine
source comparison passes with 183 local and 177 reference files, no pending
extractions. These checks do not claim a new human/device review. First PR head
`bda380b4890fcb02125f848dca14c7e469f3abb1` failed closed-page accessibility checks
because the trigger's spoken name omitted its visible keyboard hint.
The corrected trigger uses its native visible text as
its accessible name, and a local closed-trigger axe check now covers that state.
The correction passed 38 pinned Chromium palette/Services/full-page accessibility
checks and nine pinned WebKit palette cases, including the closed trigger.
Corrected head `84490c695dab72b7746fed9dd60fcd98eea9056b` passed full Node 22
preparation (244 tests, zero dependency vulnerabilities), published-tree
fingerprint `1a829d5753d90045b6edda3b61779ec796a92846f7296344cc6fed91838f8ba3`,
all five PR gates and fresh Actions/JavaScript CodeQL without reruns.
The resulting main independently passed all five push gates, fresh CodeQL and
the zero-open-alert policy. The actual `cleaning-ci-approved-main` tag matched
that exact revision. Workers Build `427edff6-d372-4b57-b85e-db774d67c67d`
succeeded (check `119517669099`) at 22:16:30 UTC.
[Initial push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39684290837)
passed at 22:16:40 UTC and its automatic
[post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39685313539)
passed at 22:17:17 UTC, both on attempt one. Both hosts served the exact revision;
TLS 1.0/1.1 were rejected and TLS 1.2/1.3 accepted. Existing CBC/static-RSA
observations remain separate from protocol acceptance.
Live read-only Chromium review on the canonical host at 320px/dark and www at
1440px/light passed search, add-on pricing navigation, dismissal and focus
restoration with zero write requests. Both live captures were visually reviewed.
This evidence-only closeout changes no runtime or operator procedure.
This feature remains separate from the pricing release recorded below and AlienX's
independent release evidence.

## October 21 verified add-on starting-price release

The owner requested starting prices on Pricing, explanation-focused Services,
existing add-on selection on Quote, and a simple homepage link to the pricing
section. The released page uses the lower end of the owner's supplied ranges and
labels rates per window, room, door, kitchen, shower/tub, can, bed, load or affected
room as applicable. Final prices depend on size, condition and specific needs and
are confirmed before the appointment. Wall Spot Cleaning remains removed.
All twelve rates and units were supplied by the owner; no business rates are invented.
[PR #94](https://github.com/Cassileigh/cleaning-by-cassi/pull/94) resolved
[issue #93](https://github.com/Cassileigh/cleaning-by-cassi/issues/93) and merged as
`45f5742132c0109cafc2d2eecb1a9888775c541d`. Final Node 22 preparation passed
244 unit tests, source/history scans, formatting, build/type/target checks, Worker
dry run and a zero-vulnerability dependency audit. The fetched PR head and merged
main both matched the prepared fingerprint. Pinned WebKit review at 320, 768 and
1440 pixels in light and dark verified all twelve amounts and units, no clipped
card text or page overflow, zero axe violations, and the homepage deep link with
its heading below the sticky header. Desktop and mobile captures were reviewed.

All five required checks passed on the up-to-date PR head and resulting main.
Fresh Actions and JavaScript CodeQL and the zero-open-alert policy passed. The
actual `cleaning-ci-approved-main` tag matched the merged revision; Workers Build
`42fffbea-a60a-41c3-9b9d-6ff6f7ccd5c5` succeeded (check `119369751514`).
[Push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39640536486)
and its automatic [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39642651255)
passed without reruns. Integrity verified both production hosts at that exact
revision, rejected TLS 1.0/1.1 and accepted TLS 1.2/1.3; CBC/static-RSA observations
remain separate. Additional read-only checks confirmed all twelve live starting
prices and units on both hosts. No real quote or replacement email was sent.

The unmodified local peer comparison passed complete 181/176 inventories after
the separately prepared AlienX Dependabot-label alignment. Cleaning #89's working
default-label configuration remains in place; AlienX's counterpart was subsequently
released independently.
The older beta/account/device limits below are not changed by this pricing release.

## October 21 production monitoring recovery

The pre-pricing baseline `cc1c0f575dbb070869adeb7a4c96589f6865b842` passed all five
release gates, fresh CodeQL and the zero-open-alert policy. Its actual approved-main
tag matched that revision. The initial [push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39626971698)
timed out at 15:50:14 UTC waiting for deployment; Workers Build completed later,
at 15:53:07 UTC. Read-only release checks then confirmed the exact main was live.
One unchanged-revision failed-job rerun passed at 16:41:16 UTC; the failed first
attempt remains recorded. Its automatic [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39637001903)
passed at 16:41:56 UTC, verifying the exact revision on both production hosts,
rejecting TLS 1.0/1.1 and accepting TLS 1.2/1.3. CBC/static-RSA observations remain
separate from protocol acceptance. The older scheduled Smoke body-consumption
failure in #88 was corrected by #89; the current successful Smoke uses that fix.
These results establish the production baseline before the pricing release.

## October 19 verified release and beta disposition

[PR #85](https://github.com/Cassileigh/cleaning-by-cassi/pull/85) corrected
the visual-theme test race found in AlienX #143. A late, hidden Turnstile
response input no longer changes a snapshot of visible colors; the new
regression still detects an actual visible color change. The shared test is
byte-identical to AlienX [#151](https://github.com/AlienX420710/alienx-smarthome/pull/151),
which independently deployed at
`028e2b85ad07bec4c1319337f0a2fcc963481b51`.
AlienX [#150](https://github.com/AlienX420710/alienx-smarthome/pull/150)
previously corrected the two heading-contrast test files found in the final
source audit. Reciprocal `verify:peer` checks now classify 176 AlienX and 181
Cleaning implementation files with zero pending extraction; shared engineering
implementations match while site contracts remain separate.

Cleaning #85 merged as `39e185a8996857e37a43c9731e4b6403eec821ae`.
All five required checks, fresh Actions and JavaScript CodeQL analyses, the
zero-open-alert policy, the exact `cleaning-ci-approved-main` tag and Workers
Build check `118266811835` passed for that revision.
[Push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39311739541)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39312939098)
verified the exact revision on both production hosts. The live protocol check
rejected TLS 1.0/1.1 and accepted TLS 1.2/1.3. Engineering parity is complete
in [#39](https://github.com/Cassileigh/cleaning-by-cassi/issues/39) and
[AlienX #122](https://github.com/AlienX420710/alienx-smarthome/issues/122).
These automated results do not establish private account, physical-device,
mailbox or owner business acceptance.

### Earlier shared application release

[PR #84](https://github.com/Cassileigh/cleaning-by-cassi/pull/84) merged as
`ebe2f6f93f581585bca6ca7b5a5cfebf542fa075`. Its shared application engines,
site adapters and maintained engineering inventory are source on main, no longer
candidates. The 181-file inventory classifies every tracked or candidate
implementation file with zero pending entries. The shared request/form,
confirmation, preferences, status, command-palette, navigation, metadata and
accessibility mechanics are implemented; business identity, route/form contracts,
recipients and presentation remain site-specific. The subsequent peer audit
found the contrast-test drift and hidden-input test race resolved above.

All five required checks, fresh Actions and JavaScript CodeQL analyses, and the
zero-open-alert approval policy passed for the exact merged main revision.
Workers Build `117581399918` succeeded. [Push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39095198909)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39095662138)
succeeded for both production hosts; Integrity also passed live TLS protocol
acceptance. This was the verified Cleaning release before #85. These checks
established source, deployment and automated production acceptance at that
revision, not private account, inbox, original-device or owner business acceptance.

### Beta disposition

[Issues #32](https://github.com/Cassileigh/cleaning-by-cassi/issues/32) and
[#33](https://github.com/Cassileigh/cleaning-by-cassi/issues/33) closed
`not_planned` for the beta engineering scope, not as completed private/operator
or device/business verification. The owner's October 14 report of iOS/Windows
Safari/Chrome accessibility passes, intended daily mail arrival and
GitHub/Cloudflare MFA remains attributed owner evidence. Exact tested device,
browser and release versions; independent failure-alert receipt; private token,
WAF and recovery inspection; isolated no-mail recovery; public Facebook review
destination; and business-copy acceptance were not established by these releases.
The credential-shaped Resend key display name is an account-inventory concern,
not evidence of exposure or compromise; identify usage and scope privately
before any credential change. See the owner/operator handoff below.

[Issue #34](https://github.com/Cassileigh/cleaning-by-cassi/issues/34) closed as a
completed **decision**, not an implemented stricter CSP or reporting service.
The existing enforced policy remains. The contract records a reasoned deferral
of nonce/hash policy replacement until parser roots, Turnstile and cache behavior
are proven, and of report collection until an operator, bounded ingestion,
redaction, retention and alert ownership exist. No exploit or credential leak is
inferred from these optional hardening decisions.

## Historical release and candidate evidence

The dated sections below preserve earlier candidate claims and failures as they
stood at the time. Their pending-release and open-issue wording is superseded by
the current release and beta disposition above; it is not a current checklist.

### October 15 review-thread policy documentation release

[PR #79](https://github.com/Cassileigh/cleaning-by-cassi/pull/79) corrected the
stale review-thread policy record and merged as
`99da3460dd4572004ef910a40e6c543300eb7dfa`. All five required checks passed
on its current PR head. The resulting main revision passed all five gates, fresh
Actions and JavaScript CodeQL analyses, and the zero-open-alert policy. The
`cleaning-ci-approved-main` tag points to that exact revision. Workers Build
`4ba64f8f-9925-4bb3-82fd-25cb32a0b713` succeeded. [Push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38661387664)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38662163108)
succeeded; Integrity verified the exact revision on both production hosts and
rejected TLS 1.0/1.1 while accepting TLS 1.2/1.3. CBC/static-RSA negotiation
remains observed. This was the verified release at the time, superseding #65 below.

The review-thread requirement was verified; issue #32 then remained open for private
account, receipt and isolated recovery acceptance. Physical-device and business
acceptance (#33), CSP/reporting decisions (#34), and broader parity (#39) were
still open. The automated release checks did not establish those separate outcomes.

### October 16–17 shared application completion candidate — superseded by #84

The October 17 head `eabfef1b2b3bf7685374884ef83e1ad756611547` passed
build/security, responsive, Safari/WebKit and performance checks, but its
[accessibility run](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/39080251950)
failed one light-theme Services heading measurement. The retained trace shows a
canvas-colored strip at the bottom of the masked heading capture: the reported
1.031566 contrast is white against the page canvas, rather than the banner's
painted gradient. Supplementary installed-Chrome captures measured 5.528352
across three viewport heights; these are diagnostic evidence, not pinned CI.
The shared contrast helper now centers each heading in the usable viewport
below a sticky/fixed banner before reading text rectangles and taking the masked
capture. A fractional viewport-edge regression covers that geometry. Thresholds
and every sampled text-rectangle pixel remain enforced; the failed run was not
retried. The existing negative-gradient fixture now places its pale endpoint
under the text in both engines: the original WebKit text run ended before the
old pale endpoint, and both the original and corrected helper correctly measured
that old fixture above the failure threshold. The fixture still requires both
poor-contrast examples to fail. The three contrast regressions passed in pinned
WebKit and supplementary installed Chrome. The combined pinned-WebKit run passed
12 of 13 cases, including both existing Services accessibility cases; the dark
768px add-on test reached its unchanged 30-second whole-test limit at the fourth
card-count assertion. Its failure evidence is retained without rerunning it or
increasing limits. An earlier restricted run could not reach the local preview;
that transport failure is not a passed browser check. Fresh candidate preparation
and CI were required at that point; the later #84 release evidence is above.

The owner requested completion of remaining engineering work. At that point, candidates
extract shared request-boundary, schema, provider-acceptance, form-client,
confirmation, preferences, status, command-palette, document metadata, navigation
and accessibility mechanics. Fields, templates, route contracts, brand presentation
and optional controls remain explicit site adapters. Full source inventory and
each site's independent preparation, browser gates and production chain were
required; local work alone was not a deployed release.

Initial PR security scanning found that the inventory's HTML-script regular
expressions missed noncanonical closing tags. The validator now uses the existing
pinned HTML parser; whitespace, malformed endings, quoted attributes and nested
templates have regressions. The original CodeQL failures are retained in PR #84
and paired AlienX #148; fresh preparation and new-head scans were required for
that candidate. The merged #84 release evidence is above.

The owner explicitly authorized this public summary on October 14:
accessibility checks passed on iOS/Windows using Safari/Chrome, intended daily
emails arrive, and GitHub/Cloudflare MFA is enabled. These are owner-reported
observations, separate from assistant-run browser tests or private account inspection.
Exact device/browser versions and tested release revisions were not provided.
Token scope, WAF/recovery configuration, isolated negative-promotion execution and
independent failure-alert receipt remain separate unresolved acceptance.

Services uses the site catalog consistently across display, quote options and API
allowlists. Wall Spot Cleaning and Every 3 Weeks are removed; remaining recurring
choices are weekly, every two weeks and monthly. Per the October 17 owner update,
twelve individual native disclosures each contain their corresponding add-on
card and brief explanation. Wall Spot Cleaning remains removed. Stars rotate
counterclockwise on expansion and clockwise on closing, respecting reduced motion.
The summary places the emoji after the star and before the title; expanded cards
show only their description instead of repeating that title.
Laundry includes washing, drying and
folding only; bed-sheet preparation requirements are retained. Homepage contact
copy now reads naturally without changing the service area.

Actual WebKit keyboard validation exposed a skipped skip-navigation anchor.
The shared page layout now gives it explicit tabindex zero, matching AlienX's
existing native tab-order policy; the original failure is retained for recheck.
The October 16 corrected build and all 42 scoped WebKit cases subsequently passed.
For the October 17 individual-disclosure update, the build and all eight new
Services WebKit cases passed, including reversible rotation, reduced motion,
keyboard operation, both themes and expanded/collapsed axe checks. The existing
dark Services accessibility case passed; the light case reached its unchanged
30-second limit during heading-contrast screenshot cleanup. That local failure
and trace are retained without a retry or timeout increase. Fresh CI must establish
acceptance for the updated head; the local timeout is not a passed check.

After the owner's emoji/title refinement, a fresh build and all ten scoped
WebKit checks passed, including both existing Services accessibility cases.
The emoji now belongs to the summary and duplicate expanded headings are removed.
The earlier timeout evidence remains retained; no timeout limit was increased.

## October 13 dependency and repeated-build release

[PR #65](https://github.com/Cassileigh/cleaning-by-cassi/pull/65) merged as
`9a54e4306f6ea8fac6a8d0a972c97688258ba13b` after all five required checks passed on
the up-to-date head `57d88748f71d38c9739c50950629a7bd1b3cc8b3`. It incorporates
#66 and is paired with AlienX #137. Both repositories pin Astro 7.3.6, Cloudflare adapter
14.3.4, Playwright 1.64.0, axe-core 4.14.0, Prettier Astro plugin 1.1.1 and
Wrangler 4.149.0 with matching normalized lockfiles and shared engineering checks.
Final native Node 22 preparation passed 171 tests, both security scans, formatting,
build, target/type checks, Worker dry run and the zero-vulnerability dependency audit.
Every uploaded file hash and the fetched published-tree fingerprint matched the
prepared source. All five main gates, fresh CodeQL analyses and zero-open-alert
policy passed. The `cleaning-ci-approved-main` tag matches this merged revision;
Workers Build 115261030420 succeeded. [Push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38386088663)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38386991238)
passed, including both deployed hostnames and live TLS protocol checks. PR #66
is closed as superseded by this verified release.
Personalized website confirmation work is preserved for continuation after closeout.

Native Windows preparation exposed seven failures in the existing security-test
harness: URL.pathname became an invalid `C:\C:\...` module path. The harness now
uses fileURLToPath for its subprocess script paths, retaining all assertions.
This is a local test portability correction, not weakened production protection.

The first local preparation passed 170 tests and all checks. Subsequent shared
image preparation disables the operation cache to release decoded generated
images before replacing them on Windows; AlienX reproduced the prior repeat-build
lock. Both repositories add a two-build regression and passed fresh preparation
after this correction. AlienX's isolated navigation run passed 29 cases with one
Contact keyboard timeout; the original 12 failures remain preserved. This does not
count as local browser acceptance. Both published PR heads passed the unchanged
native Safari/WebKit and other browser gates on their configured CI runners.

The preceding documentation release #76 is verified at
`b852c79ce0078f4b70c9be1ffb71da0db5d9dac4`: five main gates, CodeQL/zero alerts,
approved tag, Workers Build 114809574004, push Smoke 38248066994 and post-Smoke
Integrity 38248840201 with TLS passed. AlienX #138 is verified after an unchanged-
revision retry of a deployment-API 504; its original failure is retained.
Broader parity and separate device/inbox/account/recovery acceptance remain open.

## October 12 canvas and preparation release

[PR #75](https://github.com/Cassileigh/cleaning-by-cassi/pull/75) merged as
`be1fd8d5478608489f6c57b9e9cb155cc71862c4`. All five required checks and CodeQL
passed on its up-to-date head `26bf65d63c2f601d564c8aab5bbecaaf0af211ce`, including
native Safari and the unchanged WebKit canvas suite. The shared body-positioned
style boundary and portable preparation implementation are adopted.

Final Node 22 preparation passed on Linux: both security scans, all 170 regression
tests, build, target/type checks, Worker dry run and zero dependency vulnerabilities.
The published tree matched its preparation fingerprint and shared-source comparison
passed. Executable-bit/symlink checks and all eight offline deployment approval/
rejection scenarios remain enforced. The earlier preparation receipt was replaced
after the final portability edits; it was not reused to validate new bytes.

All five main gates, both fresh CodeQL analyses and the zero-open-alert check
passed. [Release approval](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38246214670)
published the exact merged SHA to `cleaning-ci-approved-main`; Workers Build
114801030118 succeeded. [Push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38245442858)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38246374670)
passed at that revision. This is the verified implementation release, superseding
PR #74 below.

Paired [AlienX #135](https://github.com/AlienX420710/alienx-smarthome/pull/135)
merged as `4c5468f3b2d5b9947dd2259206552ad878777972` after its own five PR gates.
Its final native Windows preparation passed 177 tests and the published tree
fingerprint. The Contact WebKit blocker is resolved in automated CI; earlier
failures below remain historical evidence. Broader parity (#39 / AlienX #122),
physical-device, inbox, account and recovery acceptance remain open. No live form
submission or mail was sent during this work.

## October 10 PR #74 release verification

PR #74 merged as `c19459468e5e13b03fda56b68a40bf4c33c2409c`.
Fresh GitHub inspection confirms all five main gates, both CodeQL analyses,
zero-open-alert policy and release approval passed. The approved-main ref matches
this SHA and Workers Build 114290853647 succeeded.
[Push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38078152292)
and [post-Smoke Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38078676194)
passed, including the TLS protocol step. Later scheduled Smoke 38095729835 and
Integrity 38089703974 also passed at this revision. This supersedes PR #73 as the
verified implementation release; account, inbox, device and recovery acceptance
remain open.

AlienX #135 at `f3b1c12e92f8f8d17ecfab3e764e734c7153db3e` still fails three
Contact canvas comparisons in WebKit job 114287913749; 108 cases and native
Safari passed. Removing the unused animation did not resolve the mismatch.
Its retained JSON confirms the mismatch persists after capture. The PR remains
blocked; no claim of a confirmed root cause or completed shared parity is made.
AlienX production remains on approved `5054f18e0837ec1228c928b7e273dd79847b0575`,
with passing Smoke 38095594737 and Integrity 38089697226. No live mail was sent.

The paired candidate introduces shared `canvas-ready.js` before form markup in
both headers, with peer verification covering the same source. Pinned WebKit 2359
locally reproduces AlienX's Contact mismatch; synchronizing root/body styles after
the head's CSS links corrects it. Synchronization in the early head preference
script did not correct Contact. Existing canvas assertions remain unchanged;
macOS CI and independent release verification are still required.
October 11 local validation: both production builds passed; all six unchanged
Quote canvas cases and AlienX's eight Contact canvas cases passed on Windows
WebKit 2359. Source parity passes. Windows `prepare:pr` cannot launch npm
(`spawnSync npm ENOENT`); full preparation uses an isolated Linux checkout with
Node 22 instead. Local results do not waive exact-head CI, native Safari or
independent production verification. Production evidence above belongs only to
merged PR #74.

Cleaning's full Linux preparation passed, including 170 regression tests and
zero dependency vulnerabilities. AlienX's Linux preparation passed its tests but
failed prerendering because this host's WSL 1 cannot allocate the Worker runtime's
required address space. Both preparation scripts now invoke the actual Node/npm
CLI and use Git index executable bits on Windows; mode and symlink regressions
remain enforced. This portability change requires fresh native preparation for
the final candidate; the earlier receipt does not validate the new bytes.

October 11 GitHub refresh found unchanged main and PR heads. Scheduled Smoke
38141656598 and Integrity 38143547948 passed at Cleaning's approved main;
AlienX Smoke 38141271932 and Integrity 38143502201 also passed at its approved main.

## October 10 fresh GitHub continuation

Cleaning PR #73 is production verified at
`8ea160addc9a3bddf8dfa89f554215a42be44a39`: all five main gates, fresh
CodeQL and zero-open-alert policy passed, release approval succeeded and
Workers Build 114222899863 passed. [Push Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38055038791)
verified the exact revision at 13:22:38 UTC; [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/38055479956)
verified both hosts at 13:23:12 UTC. This supersedes the missing-scan/deployment
blocker below; the original failed runs remain historical evidence. Scheduled
Smoke 38063627078 also passed. Heartbeat inbox receipt and account/device/recovery
acceptance are separate and remain open.

AlienX #135 f15a219 passed four required gates; WebKit job 114221801365
failed three Contact canvas comparisons (108 passed), while native Safari passed.
The retained screenshot is styled, but the original computed body style reports
transparent background and no inherited palette. The buffer-only JSON attachment
was not present in the uploaded test-results directory with the line reporter.
Both repos now write the diagnostic JSON to disk before attaching it, retaining
the original assertions and measurements. AlienX removes the unused registered
root-gradient property/transition and palette leftovers after the opaque-canvas
migration; no painted surface references them. Whether this removes the WebKit
mismatch still requires fresh CI; it is not a confirmed browser root cause.
Paired work continues in AlienX #135 / Cleaning #74. No live mail was sent.

## Historical October 9 repeated-failure audit — remediation candidate

October 10 follow-up: both full local Node 22 preparations passed and the
published trees matched their validated fingerprints (AlienX #135 f182d1ea,
Cleaning #73 a14cfe28). AlienX passed four required PR gates, but WebKit job
114219507443 still failed four Contact canvas comparisons (107 passed).
Document/load readiness was insufficient; the root retained its theme while
the body reported transparent background, normal scheme and no inherited canvas
variable. Do not merge or claim that cause fixed. Shared capture tests now retain
the failing screenshot and post-capture style diagnostics before asserting the
original measurements; neither recapture nor changed observations erase failure.
Cleaning's remaining browser gates and both main release chains remain pending.

Reachable branches, tags and all PR heads contain 866 AlienX and 401 Cleaning
commits. The API lists 104 AlienX and 46 Cleaning PRs, including closed/unmerged
work. Paginated failed-run inventory returned 461 AlienX and 167 Cleaning runs;
606 failed-job logs were retrieved across those runs. These are retained failed
runs, not a count of defects or every historical push: deleted/unreachable work,
provider-internal logs and earlier failed attempts in currently successful runs
are outside that inventory. Intentional canaries are not product regressions.

AlienX had 80 failed Source formatting steps, including deliberate diagnostic
failures; 65 logs contained Prettier style-failure evidence. Cleaning had 11 failed
Source formatting steps plus its October 6 combined preflight formatting failure.
History repeatedly shows formatter-preview commits, guessed whitespace repairs,
and follow-up removal of diagnostics. That is a final-byte execution failure;
adding more prose instructions alone does not enforce validation. Existing pinned
format/preflight contracts remain; the new preparation command records the checked
source fingerprint, invalidates it on later edits, and compares a fetched published
commit to those bytes. It is local evidence, not a substitute for trusted CI.

Other repeated categories include install/dependency failures, actual browser and
contrast defects, trace-capture failures, deployment-target/provisioning incidents,
missing fresh security scans, and live revision waits. Earlier repairs and their
failed evidence remain below; do not reapply old work or classify every red check
as an application compile failure. Full non-content parity remains open in
AlienX #122 / Cleaning #39; the shared allowlist is not a full-file inventory.

Cleaning main e54c1e5b4a761cf4f5d706de820faba9177f64fa passed its five application
gates but security job 113325172611 timed out waiting for Actions CodeQL.
Run 37781416664 is failed while Actions job 113325175290 is listed queued with no
steps. A targeted failed-job rerun returned HTTP 403, "This workflow run cannot
be retried". Its Workers Build failed; provider-internal logs are unavailable
through this connector, so its exact internal failure is not inferred. Repeated
Smoke/Integrity checks have not observed that revision. A new legitimate candidate
must independently produce both fresh scans, security approval, provider deployment,
and exact-revision Smoke/Integrity. No wait, alert policy or deployment guard is
weakened. The owner can inspect the failed CodeQL run and Cloudflare build if the
same missing scan persists after a new push.

AlienX #135 head 884d28dd failed five WebKit Contact root/body comparisons;
its body reported transparent and no inherited palette while the root was styled.
The candidate moves the Contact script inside its HTML body and makes shared
capture readiness wait for load, fonts and two rendered frames before measuring.
This is a candidate addressing document/readiness defects, not proof of a WebKit
root cause; all existing color/opacity assertions remain unchanged. Local WebKit
could download but could not launch due to missing host libraries; dependency
installation failed on restricted setgroups. Native macOS CI remains required.
PR #136's axe-core 4.14 checks found label-content-name-mismatch in the command
button and footer wordmark. Their accessible labels now retain their visible text;
the dependency update still needs fresh independent checks after the repair.

No real form/mail test, private provider inspection or production drill was run.
Docs: updated state and operations; release/device/account/owner acceptance stays
open until its own evidence exists. These changes are not yet production accepted.

## Historical requested website terms — candidate

October 8 owner update: README live-site/quote, main-workflow and stack badges
are restored with dynamic status/version sources. Daily health mail must go only
to jordanakstulewicz@cleaningbycassi.com, never Cassi; it now has an independent
healthRecipient and fixed transport. Quote/customer notification recipients,
05:00 Chicago schedule, retries and date-based deduplication are unchanged.
Monitor expectations and mocked destination/override regressions are updated.
Deployment and Jordan's receipt of the next natural heartbeat remain pending;
no manual mail, private mailbox or provider-history inspection was performed.

October 8 Cassi continuation: follow-up pairs explicit background-color/image
assignment after AlienX #135 WebKit reported transparent inherited Contact bodies.
Shared Turnstile lifecycle now responds to container size/presentation changes;
both adapters choose compact only when less than 300px is available. AlienX also
follows its saved theme. Existing challenges, tokens and stale-callback protection
remain intact. New browser checks cover resizing and saved-theme changes.
This candidate still requires independent CI and release verification on each site.
AlienX e88b281 still exposed two stale system-dark Contact palette comparisons in
WebKit. The paired canvas now resolves constant light/dark palette values through
each element's effective color-scheme, retaining the older-browser fallback.
Cleaning's first follow-up Safari run passed; this shared correction needs fresh CI.

October 8 release verification: #52 merged as
`1d17b1ad35c7e9f4109ddc9a93039513d76accec`. All five main gates,
fresh CodeQL and zero-open-alert policy passed. Workers Build 113083053895
succeeded. Push Smoke job 113080848400 verified the exact revision and both
hosts at 00:15 UTC; subsequent Integrity job 113083134234 verified both hosts
and TLS protocol acceptance at 00:16 UTC. This supersedes the candidate
production caveats below for Cleaning's terms, canvas and smoke-freshness repair;
original failed runs remain historical evidence. Physical-device, account,
business and full-parity acceptance remain open, and AlienX #135 is independent.

The October 8 paired follow-up remains a candidate: body inherits the opaque
root background after AlienX WebKit observed a root/body mismatch. Smoke groups
include event type so scheduled monitoring cannot cancel push release evidence;
Cleaning scheduled run 37693642363 cancelled push 37693468744 on the earlier
#51 revision. Exact-SHA and successful trusted-push Integrity requirements remain
unchanged, with shared regression coverage. No real quote/mail/account operation.

The owner requested the missing policy using AlienX's recent policies as a reference.
Cleaning already had /privacy; /terms now provides website terms through PageLayout.
Both policies are linked from the footer and quote notice. The copy follows current
quote and starting-price behavior without adding fees, booking promises, entity
claims or consent fields. The new route is included in all shared route checks.
Initial PR #52 checks caught narrow-screen overflow from the terms contact address
and insufficient inline-link distinction on review and policy pages. Policy text
now wraps long addresses and prose links have persistent underlines; replacement
exact-head checks are required before release. No accessibility rule is waived.
This scoped request does not close #33's broader device/business acceptance;
independent production verification remains pending.

## Historical October 7 sitewide capture repair — candidate

The owner requests AlienX #134's capture fix across every URL on both sites.
A shared opaque html/body canvas replaces route-specific transparent root gradients;
site palettes, artwork and content remain separate. Full-page Chromium/WebKit
coverage now includes every configured HTML route, receipts, policies and error
pages in both themes and multiple widths. Captures are retained for seven days.
AlienX also replaces the homepage call-to-action's radial wash with an opaque
linear gradient and extends readable light header/footer accents across routes.
These are candidate changes; original-device iOS Full Page results and independent
production verification remain pending. Existing security/release gates and all
unresolved parity, device, account, recovery and business findings remain open.

## Historical October 7 smoke freshness repair — candidate

Cleaning's documentation release d9de7bedfaba3a920beba7af06885e7a201cfa53 passed
all five main gates and Workers Build 113019952521. Smoke 37686977369 passed
cache-busted Integrity on both hosts, then its bare final release URL returned
previous revision 8fc826f8cc60f879ddffeb5947d990786fc07355 at 21:13:03 UTC.
Cleaning #50 retains this failure. The exact cache/edge cause is not established.
Shared Smoke now requests fresh responses consistently; mocked regression proves
the final mismatch still fails. This candidate requires independent PR/main and
production verification. No gate, threshold, mail or account control is weakened.
Remaining parity and owner/device/account/recovery findings stay open.

## October 7 shared challenge widget — verified

The common Turnstile lifecycle now handles duplicate loads, page-swap cleanup,
stale callbacks and provider reset/remove errors. Site actions, response fields,
widget presentation and security feedback remain explicit adapter inputs. Shared
unit and browser regressions are included in the existing mandatory gates and
peer comparison. PR #48 merged as `8fc826f8cc60f879ddffeb5947d990786fc07355`.
All five main gates, fresh CodeQL and zero-open-alert policy passed; the approved
ref matched this SHA and Workers Build 112767960370 succeeded.
[Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37613175252)
and [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37614096712)
verified this exact revision on both production hosts, including TLS protocol
acceptance. AlienX independently verified its paired #131 release after an initial
asset-availability failure; that failure and recovery remain in AlienX #132.
This supersedes the navigation release below as the verified implementation.
The owner-approved personalized website confirmations are still pending; pricing,
Cloudflare changes and new confirmation emails are outside that feature scope.
Broader form/UI
parity (#39 / AlienX #122) and all owner/device/account/recovery gaps remain open.
No live form submission, replacement heartbeat or private account operation was run.
This evidence-only documentation follow-up needs no recursive state update.

## October 6 shared navigation release — verified

Both sites now use the same navigation-rail and command-trigger implementation.
It reveals the active link after layout/font/page lifecycle changes without moving
document scroll or keyboard focus, disconnects stale observers during page swaps,
and binds global listeners once. Unit coverage includes stale callbacks, manual
scroll preservation and command-opener focus. PR #46 passed all five exact-head
gates and merged as `c1038f011d785f74b3cb6b927950416ff6952bc7`.
All five main gates, fresh CodeQL and zero-open-alert policy passed. The release
approval ref matched this SHA and Workers Build 112626419051 succeeded.
[Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37569480235)
and [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37570078893)
verified this exact revision on both production hosts, including TLS protocol
acceptance. The expanded migrated-component peer comparison also passed locally.
This was the verified implementation release on October 6; broader UI/schema parity in
#39 / AlienX #122 and owner-dependent acceptance remain open. CBC/static-RSA
cipher observations are not closed by TLS protocol success. No real quote,
replacement heartbeat, private account inspection or recovery drill was performed.
This evidence-only documentation follow-up needs no recursive state update.

## October 6 shared application engine — verified

The paired application changes consolidate Worker/mail/heartbeat adapters, status
readiness and method handling, and common form stream/abuse/verification/retry
primitives. AlienX now rejects malformed limiter bindings as unready; both status
routes preserve restrictive API headers through middleware. Site forms, recipients,
confirmation permissions and retry identities remain separate explicit inputs.
PR #45 merged as `89809bd47c7cbb42ff16a208cf989b59f0db8082`.
All five exact-main gates, fresh CodeQL and zero-open-alert policy passed;
the approved-main ref matched this SHA and Workers Build 112620796841 succeeded.
[Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37567674476)
and [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37568276883)
verified this revision on both hosts, including TLS protocol acceptance.
Parent #39 stays open for UI behavior, remaining route/schema extraction and
full parity inventory beyond the migrated-component allowlist. All existing
owner/device/account/recovery acceptance gaps remain open; no real mail test or
private account operation was performed.

## October 6 diagnostic parity follow-up — verified

The manual WebKit runner and workflow now share one implementation, retaining
traces, screenshots, preview logs and baseline failure semantics in both repos.
Regression coverage blocks external requests/local writes and verifies altered
modes cannot count as release acceptance. The peer verifier now covers this
previously omitted tool and workflow. PR #43 passed all five exact-head gates and
real macOS WebKit diagnostics, then merged as
`ee5edf747a63bc7bf8dfafc9bbf403aa738170e9`. All five main gates, fresh CodeQL and
zero-open-alert policy passed. Release approval published this exact SHA and
Workers Build 112468489765 succeeded. [Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37520859629)
and [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37521751610)
verified this revision on both hosts, including TLS protocol acceptance. Full
application parity and owner-dependent checklist items stay open. No real mail or
account/recovery operation was performed. This evidence-only follow-up needs no
recursive state update.

## October 6 shared infrastructure and quote release — verified

PR #41 merged as `10797180847f5d2b61d3c46a85df6874a500f874`.
All five exact PR-head and main checks passed, including native Safari, WebKit,
rendered-text contrast, quote-error interactions and all three Lighthouse samples.
Main's fresh CodeQL analysis and zero-open-alert policy passed.
[Release Approval](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37474755195)
published the approved-main ref for this SHA. [Workers Build](https://github.com/Cassileigh/cleaning-by-cassi/runs/112307518333)
succeeded; [Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37473788598)
and [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37474945954)
verified the exact revision on both production hosts. Integrity also passed the
live TLS protocol checks. This supersedes the failed prior promotion below.

The shared implementation now covers framework configuration, revision metadata,
security headers, release approval, security/code-scanning checks, integrity/SEO,
production Smoke/TLS, image processing, monitoring, browser tooling and normalized
dependency locks. Site inputs retain business identity, routes, form schemas,
recipients and rendering requirements. Expanded verify:peer passes for migrated
components. #39 / AlienX #122 remain open for remaining application-level
implementation differences, including form middleware/status handlers and manual
browser diagnostics. An allowlist comparison does not certify every source file.

CBC-13 / #35 is implemented and deployed: shared scheduled-mail cleanup cancels
failed response bodies best-effort without changing permanent/transient retry
outcomes, schedule, recipients or stable keys. Mocked tests cover canceled,
missing and rejecting bodies. CBC-06's #36 field-error follow-up is implemented
and deployed: safe field mappings, preserved descriptions/values/retry identity,
accessible errors, first-invalid-field focus and form-level fallback have handler
and browser regression coverage. Duplicate/file/control checks and Turnstile
remain intact. No real quote or replacement heartbeat was sent; successful source
and deployment tests do not establish provider delivery or inbox receipt.

The migration corrected false Safari/contrast assumptions, then found and fixed
real hero-text contrast by darkening the photo overlay. Rendered-text fixtures
cover child colors, gradients and production CSP without weaker thresholds.
The final candidate's Quality failure was unformatted Markdown table padding in
this document. Pinned Prettier repaired it; all five checks passed on the resulting
published commit before merge. This was missed final-file verification, not a
reason to relax formatting. October 6 dependency findings were patched with
smol-toml 1.9.0 and source-map-js 1.2.2 without audit exceptions.

#32 retains private account/mailbox, independent alert receipt and isolated
recovery evidence; #33 retains real-device and owner business acceptance; #34
retains real-widget CSP compatibility and reporting ownership. Live ruleset
review also found conversation resolution required in AlienX but not Cleaning;
#32 records the exact manual settings change because the connector cannot write
rulesets. No private account inspection or production recovery drill was run.
This evidence-only documentation closeout needs no recursive state update.

## Historical October 5 engineering alignment — partial release acceptance

The owner requires identical engineering except for site content/configuration.
The preflight repair merged as PR #38 / main
`b9a1f36639cbde4007bbc0b032b2ad61b77db042`. Its required checks, code-scanning
policy, Workers Build, [Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37360074481)
and [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37360660074)
passed; Integrity observed that exact revision on both production hosts.

Later main `1cd22cd93532e1ee032cfe1f6abfe7f20663c3b6` is **not production accepted**:
Safari and CodeQL were cancelled, the fresh-analysis policy failed, Workers Build
failed, and [Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37384302374)
exhausted its expected-revision wait. A failed promotion does not establish an
outage of the prior live release. The later #41 release above passed its own complete
exact-head/main/deployment evidence chain. This failed promotion remains historical
evidence. Full engineering parity and #32–#34 were open at that release; current
dispositions are recorded above.

## Previous verified application release

October 2, 2026: PR #28 merged as `308138f43c22f49a0fbfeb1806a547181ad5e4d4`.
All five exact-main gates passed: [Quality](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37079024725),
[Responsive](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37079024761),
[Accessibility](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37079024831),
[Lighthouse](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37079024738),
and [Safari/WebKit](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37079024819).
[CodeQL](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37079024161)
and Quality's fresh-analysis/zero-open-alert policy passed. Workers Build
`b1c315d7-f9f2-4bbe-9d35-bece8d7d9936` succeeded, followed by
[Smoke](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37079024655)
and [Integrity](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/37079364227)
for this revision. CBC-11 and CBC-12 are closed by this release evidence.

The release adopts linked issue/PR coordination and templates, bounded Safari
readiness before unchanged layout assertions, retained Safari diagnostics,
Lighthouse stderr/no-report handling with one trace-only retry, and the scoped
devalue 5.9.4 repair. Required budgets and protections remain unchanged.
At that release, private account, mailbox, physical-device, usability and
optional-hardening work remained open in #32–#36. This evidence-only update needs no recursive closeout PR.

## Historical source and release evidence

September 30 comparison baseline: main `6b154ec319d6728c0764df9f0301c0910fbc4eba`
(PR #27). Source is merged; this revision is not production-accepted. Four main
gates and current code-scanning inventory passed, but
[Lighthouse 36708472528](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/36708472528)
failed homepage performance 0.84 against 0.85. Its report recorded LCP 3050 ms
and TBT 375 ms; these locate symptoms, not a proven root cause. No low-score rerun.
Workers Build check 109865377183 failed; provider build logs were not available
in this comparison, so do not attribute its precise cause to token/rate limits.
[Smoke 36708472605](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/36708472605)
and later 36724726290 timed out waiting for the expected revision.
[Integrity 36727594169](https://github.com/Cassileigh/cleaning-by-cassi/actions/runs/36727594169)
failed with "Production revision did not stabilize" before full acceptance.
These failures do not by themselves prove the older live site is down.

PR #28 head e888750 failed Lighthouse 36746021701 (0.65; TBT 1939 ms).
The offscreen-rendering experiment at c41a7c0 passed the four other gates but
failed Lighthouse 36777620088 (0.60); it was removed. Diagnostic-only head
de0d7c6 scored 0.85, which is variability evidence, not a runtime fix. Its trace
showed 104 ms AVIF decode. Failing and passing reports used Chrome 154 and 153
respectively, with CPU benchmarks 696.5 versus 2877.5. These are observations,
not proof that the browser version alone caused the regression.

The next repair serves the existing WebP hero (same artwork/layout) to avoid
that AVIF decode and uses Playwright's exact locked Chromium for Lighthouse,
removing runner-installed browser drift. Full traces/numeric diagnostics are
retained. All budgets, cold-cache semantics, sample counts and retry rules stay
unchanged. Scroll/focus/print regression coverage passed in the prior CI run.
Local browser installation failed (invalid archive); fresh exact-head CI and
main/Workers/Smoke/Integrity must verify the repair before CBC-11 closes.

Before PR #28, the last recorded complete release evidence was PR #25 main
`dca370f9b02174c1b57de367ec92ff3f3c83c1f2`: Lighthouse 36646214983,
Smoke 36646214948 and Integrity 36646563085. This is historical and is superseded by the verified release above. Preserve failed override run 36490727584.

October 2 preparation in PR #28: de08849 passed Quality, accessibility,
responsive and Lighthouse but failed native Safari at /quote-success (768px,
sameRow); all 25 WebKit interactions passed. This failure is preserved in #31.
A fresh audit also identified high-severity devalue <=5.9.2 advisories; the scoped
lockfile repair selects 5.9.4 within the existing range. Independent Dependabot
PRs #29/#30 remain untouched. PR #28 verification is now recorded above; no peer evidence substitutes for it.

## Findings and acceptance

Fresh September 30 comparison: npm ci, all-severity npm audit (zero findings),
95 unit tests and repository/reachable-history scans passed locally. fast-uri
3.1.8 is remediated. The scoped Miniflare Undici override remains deliberate;
do not replace it with AlienX's global override just for parity.

| ID     | Disposition                                                   | Evidence or remaining acceptance                                                                                                                                                                                                                                           |
| ------ | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CBC-01 | Verified September 26                                         | Integrity uses trusted workflow revision, release SHA as data, no cache or retained credentials.                                                                                                                                                                           |
| CBC-02 | Main execution verified September 26                          | Fresh exact-main Actions/JS/TS analyses, no warnings/errors, zero open alerts; bounded complete pagination. API/stale/malformed evidence fails closed.                                                                                                                     |
| CBC-03 | Implemented                                                   | Secret-free Worker example/local hostname policy; no production defaults or new PUBLIC architecture.                                                                                                                                                                       |
| CBC-04 | Implemented; consolidated                                     | One register, contract, operations and pinned history; no duplicate status narratives.                                                                                                                                                                                     |
| CBC-05 | Beta scope closed `not_planned`; operator evidence incomplete | Required PR/five strict checks observed, historical delivered heartbeat and offline rejection/recovery passed. Owner reports intended mail arrival and GitHub/Cloudflare MFA. Private account, independent alert receipt and isolated recovery evidence remain unverified. |
| CBC-06 | Beta scope closed `not_planned`; owner acceptance incomplete  | Owner reports accessibility checks passed on iOS/Windows using Safari/Chrome. Exact devices, browser versions and tested revisions were not supplied. Facebook review destination and business-copy acceptance remain separate.                                            |
| CBC-07 | Verified at ee9f3e8                                           | Legacy cross-domain and display-capture denial on dynamic/static paths.                                                                                                                                                                                                    |
| CBC-08 | Decision complete; stricter policy deferred                   | Existing enforced policy retained. Trusted roots, parser scripts, nonce/cache design and real-widget acceptance are required before replacement; see October 14 contract decision. No exploit is claimed.                                                                  |
| CBC-09 | Decision complete; no collector provisioned                   | Operator/destination, bounded ingestion, redaction, retention and actionable synthetic evidence are prerequisites; see October 14 contract decision.                                                                                                                       |
| CBC-10 | Core verified; later candidate tranche released PR #23        | Shared candidate/live assertions, strict seven-capability parsing, API/error/static coverage; retain exact-revision evidence and no live quote tests.                                                                                                                      |
| CBC-11 | Verified at 308138f                                           | Prior Lighthouse/promotion/Safari failures retained below; exact-main five gates, Workers Build, Smoke and Integrity passed for PR #28. Resolve causes and verify a fresh exact-main release end to end.                                                                   |
| CBC-12 | Verified at 308138f                                           | Runner classifies stderr-only NO_NAVSTART before report parsing; subprocess regressions enforce one retry, retained diagnostics and rejection of stale/malformed/unrelated failures.                                                                                       |
| CBC-13 | Verified October 6                                            | Shared heartbeat cleanup and mocked failure-path tests deployed in PR #41 / 1079718, with exact-main checks, Workers Build, Smoke and Integrity passed. No live mail test was performed.                                                                                   |

PR #23 runtime/navigation changes passed at 5522d60440bfe66cb92adde8f2ce3a75c9eb77d4,
Smoke 36490018374 and Integrity 36490418251. Earlier layout/Lighthouse failures
remain in history. No audit-wide or account-security completion is claimed.

## Post-beta owner/operator handoff

The following are optional follow-ups or independent human/operator acceptance,
not pending beta engineering release gates. Issues #32 and #33 were closed
`not_planned`; closure does not certify their unperformed checks. Reopen a
scoped issue if a real defect is reproduced or an owner elects to fund the
specific follow-up. Issue #34 completed the hardening decision and did not
implement a stronger CSP or a report collector.

| Priority / finding                   | Next action and completion evidence                                                                                                                                                                                                                          | Responsible role       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- |
| CBC-05 — optional operator review    | If the operator chooses, verify independent failure-notification receipt, private credential/MFA/WAF and recovery settings, and isolated no-mail rejection/recovery. Owner-reported mail arrival is not independent alert receipt. No real quote test sends. | Account operator/owner |
| CBC-06 — optional owner acceptance   | If desired, record physical iPad/VoiceOver/touch/keyboard/zoom results with device/browser/release identity, confirm the actual public review destination and accept business copy. File any reproduced defect separately.                                   | Cassi/human tester     |
| CBC-08 / CBC-09 — deferred hardening | Keep current enforced CSP. Revisit nonce/hash replacement only with real-widget/cache compatibility proof; provision no report collector without privacy, retention and alert ownership.                                                                     | Maintainer/operator    |

October 13 read-only verification of live ruleset 23093180 confirmed required
review-thread resolution, PRs and all five strict Actions checks. Deletion and
force-push were prohibited; this connection could not bypass the ruleset. This
confirmed the October 8 policy resolution recorded in issue #32. The remaining
account, receipt and isolated recovery work is the optional handoff above.
AlienX PR #55 merged; Cleaning adopted the matching protocol through merged PR #28. Each repository retains local authority.

## Historical comparison with AlienX

Peer baseline: AlienX main `adb8d5d9f5af7a0bfd074e44eaf119ecd5bcff1d` (October 2).
Its [local register](https://github.com/AlienX420710/alienx-smarthome/blob/main/docs/project-state.md)
owns its remaining work; these are Cleaning's dispositions.

| Concern      | Comparison and Cleaning disposition                                                                                                                                                                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Release      | AlienX's exact-main approval/build/Smoke/Integrity passed. Cleaning retained its REST verifier and independently verified PR #28 production. Do not copy approval tags without a separately reviewed migration.                                      |
| Forms        | Both have bounded input, mandatory edge limits, strict Turnstile, safe email rendering and idempotency. Retain Cleaning's multipart fields, best-effort customer confirmation and generic status; AlienX's JSON schema is not a replacement.         |
| Lighthouse   | Adapt PR #53 stderr capture in PR #28 with real subprocess regressions and per-attempt output; retain single-sample budgets. PR #28 exact-head and exact-main CI passed; future revisions need their own checks.                                     |
| Mail         | Both use a fixed daily schedule/recipient and stable provider keys. AlienX PR #79 adopted direct transport; decline its obsolete redirect rejection. Failed-body cleanup is verified in the October 6 release; keep independent senders/permissions. |
| CSP          | Cleaning's external styles/host policy differs from Astro-generated AlienX hashes. Stronger policy needs real-widget validation, not a scanner-score transplant.                                                                                     |
| Dependencies | Runtime pins match; Wrangler/Prettier/parse5 and Undici override scope differ for local reasons. Fresh audits are clean; no blanket version synchronization.                                                                                         |
| Operations   | AlienX PR #87 records its own heartbeat/inquiry receipt; Cleaning still needs independent acceptance. Neither peer evidence nor source parity closes local controls.                                                                                 |

Review limits: direct read-only requests to both sites' release/status endpoints
returned HTTP 403 from this environment. No fresh served SHA is inferred; use the
attributed GitHub checks above. No current mailbox/provider, account-settings,
physical-device or complete penetration assessment was performed. No mail sent.

## Optional account and owner follow-up details

These items were not verified in the #84 engineering release and are not
represented as beta blockers or completed controls. Their original owner/operator
checklists were closed `not_planned` in #32 and #33. The following preserves safe
handoff boundaries if the owner chooses to revisit them.

- Privately inspect Dependabot/secret alert counts and disposition, account MFA
  and recovery for GitHub/Cloudflare/Resend. Never publish secret values.
- Privately review the credential-shaped Resend key display name. The name alone
  is not evidence that a key is exposed. Identify usage and scope first; if
  exposure is established, create a domain-restricted sending-only replacement,
  update Worker securely, verify delivery, then revoke old access. Never revoke an
  unidentified live key. Review obsolete onboarding keys/read-only build token.
- Verify WAF, accessible legacy protection and one successful Cloudflare build's
  CI approved main line for the SHA. Existing owner screenshots already establish
  main/build/deploy settings and disabled preview builds; require drift evidence
  before reopening those questions. Review-thread enforcement was verified October 13.
- Confirm heartbeat inbox and independent failure-notification receipt. September
  21–26 metadata showed one delivered heartbeat daily; September 26 at 05:01:18 CDT.
  This is receiving-server acceptance, not inbox placement or September 30 evidence.
  The 05:10 Chicago monitor was observed enabled, not newly created by these docs.
- Perform a compatible isolated recovery exercise; do not cause a live outage,
  drop a heartbeat or roll back production merely to complete an audit checklist.
- Use the device protocol in operations. Keep verified Facebook profile/private
  feedback labels until the actual public review destination is established.
  Invent no reviews, pricing/surcharge/referral policy; do not change requested-date
  business rules without the owner. Record and resolve real usability defects.
- Field Core Web Vitals remain unavailable; Lighthouse is lab evidence. Do not
  add tracking simply to manufacture a field-data claim.

Header scores are dated observations: September 25 Observatory A+/140, SSL.org
9/15 headers and later A+/140 repeat. Never add blanket COEP, deprecated XSS filters,
Clear-Site-Data or unmonitored reports solely for a score. HSTS preload was a
December 18 owner decision, not a score change. Preserve
existing protection and prove real-widget compatibility before changing CSP.

## Cross-project coordination

Both owners' chat sessions can work on either repo under the local
[coordination agreement](../AGENTS.md#cross-project-coordination). Cleaning owns
its decisions and evidence; AlienX does not serve as its communication authority.
Use linked local issues/PRs for task ownership, findings and dispositions.

Historical review in PR #26 at ea93df984744d930e831796cc3f1856dbcdb5a7f:
AX-20260929-shared-brain-01 checkpoints were adopted; its central-log design is
now superseded. AX-20260929-closeout-boundaries-01 was already covered by local
email rules. CBC-20260929-handoff-01 was unsent because AlienX writes returned
403; AX-20260930-cassi-review-received-01 records the source review's receipt,
not a peer-authored reply. The [final log snapshot](https://github.com/AlienX420710/alienx-smarthome/blob/640062d13e9de63b1160137cc01bfd8f3b2d23bf/docs/chatgpt-communications.md) preserves all entries.

AX-20260929-lighthouse-stderr-01 is tracked as CBC-12 in [#31](https://github.com/Cassileigh/cleaning-by-cassi/issues/31).
PR #28 prepares stderr capture before report parsing, a single recognized trace
retry, and separate diagnostics. Native Safari waits for document/font/transition
readiness before unchanged layout assertions and stores geometry/screenshots outside
Playwright's cleaned output directory. The earlier sameRow failure remains evidence;
native Safari passed the unchanged assertions on both the PR head and merged main. This does not identify every possible source of the former timing failure.

The September 30 main homepage performance failure in
[PR #27](https://github.com/Cassileigh/cleaning-by-cassi/pull/27) (0.84 versus 0.85)
is separate; its failed evidence remains historical after PR #28 restored verified promotion.

## Issue disposition map

Issues own their historical task checklists and handoffs; this register owns
durable decisions and release evidence. No central transcript or duplicate status
document is introduced. Closed `not_planned` means the owner-dependent checks
were de-scoped from beta, not silently verified.

| Scope                                                       | Local issue                                                      | Disposition                                                |
| ----------------------------------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------------------- |
| CBC-11 / CBC-12: PR #28, Safari, Lighthouse and production  | [#31](https://github.com/Cassileigh/cleaning-by-cassi/issues/31) | Verified historical release                                |
| CBC-05: accounts, monitoring, recovery and review policy    | [#32](https://github.com/Cassileigh/cleaning-by-cassi/issues/32) | Closed `not_planned`; operator evidence remains unverified |
| CBC-06: physical-device and business acceptance             | [#33](https://github.com/Cassileigh/cleaning-by-cassi/issues/33) | Closed `not_planned`; owner acceptance remains unverified  |
| CBC-08 / CBC-09: CSP and reporting decision                 | [#34](https://github.com/Cassileigh/cleaning-by-cassi/issues/34) | Closed; decision completed, hardening deferred             |
| CBC-13: failed mail-response cleanup — verified             | [#35](https://github.com/Cassileigh/cleaning-by-cassi/issues/35) | Verified historical release                                |
| CBC-06 usability follow-up: field errors — verified         | [#36](https://github.com/Cassileigh/cleaning-by-cassi/issues/36) | Verified historical release                                |
| Shared application engines and source inventory             | [#84](https://github.com/Cassileigh/cleaning-by-cassi/pull/84)   | Merged and production verified at `ebe2f6f`                |
| Final cross-repository source parity and paired peer checks | [#39](https://github.com/Cassileigh/cleaning-by-cassi/issues/39) | Closed `completed`; paired #85 / AlienX #151 verified      |

Peer review: adapt AlienX #53/#83 diagnostics/readiness concepts; retain Cleaning's
release-gate architecture. Adopt #81 documentation-closeout practice without
recursive evidence-only PRs. Decline obsolete mail redirect rejection after #79.
AlienX's portfolio consolidation, command palette and error-page artwork are not
Cleaning requirements. No peer acceptance is transferred to this site.

## Historical evidence and consolidation map

The pre-cleanup snapshot is pinned to `ea93df984744d930e831796cc3f1856dbcdb5a7f`. These are historical documents,
not current instructions. Git history is unchanged; every removed file is
recoverable. Read the relevant evidence instead of restoring whole audits to
startup context. The current register retains unresolved findings and failures.

| Previous document            | Preserved snapshot                                                                                                                    | Current owner                                            |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `README.md`                  | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/README.md)                  | [Repository index](../README.md)                         |
| `alienx-commit-inventory.md` | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/alienx-commit-inventory.md) | This register; detailed history remains in the snapshot  |
| `asset-provenance.md`        | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/asset-provenance.md)        | [Contract](quote-security-contract.md)                   |
| `audit-follow-up.md`         | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/audit-follow-up.md)         | This register; detailed history remains in the snapshot  |
| `device-validation.md`       | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/device-validation.md)       | [Operations](release-runbook.md)                         |
| `directory-parity-review.md` | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/directory-parity-review.md) | This register; detailed history remains in the snapshot  |
| `email-health.md`            | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/email-health.md)            | [Operations](release-runbook.md)                         |
| `project-state.md`           | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/project-state.md)           | [project-state.md](project-state.md)                     |
| `quote-security-contract.md` | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/quote-security-contract.md) | [quote-security-contract.md](quote-security-contract.md) |
| `release-runbook.md`         | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/release-runbook.md)         | [release-runbook.md](release-runbook.md)                 |
| `security-parity.md`         | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/security-parity.md)         | This register; detailed history remains in the snapshot  |
| `shared-brain.md`            | [Read](https://github.com/Cassileigh/cleaning-by-cassi/blob/ea93df984744d930e831796cc3f1856dbcdb5a7f/docs/shared-brain.md)            | [Coordination](../AGENTS.md#cross-project-coordination)  |

Generated commit inventories are optional research output, not current status or
manual certification. Comparison scripts remain available; use a fresh mirror
and their documented arguments, inspect applicable current changes, and record
only adoption decisions here. Generated ledgers are now gitignored.
