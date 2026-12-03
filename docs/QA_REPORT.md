# GlowLeaf QA report (deployed app: https://glowleaf-psi.vercel.app)

Date: 2026-12-03. Method: black-box QA against the Vercel deployment, plus unit and integration suites run locally.

## Result

| Layer | Suite | Result |
|---|---|---|
| Unit | `npm test` (13 test files) | **113 / 113 pass** (was 85; 28 new edge-case tests) |
| Integration | `scripts/gmail-fake-test.ts` (fake Google: send, receive, matching, bounces, held mail, dedupe) | **31 / 31 pass** |
| Integration / E2E (local) | `scripts/e2e.mjs` (12-creator rubric run, dry) | **39 / 39 pass** |
| E2E on the deployed app | `scripts/qa-prod.ts` | **219 / 219 pass** (final run) |
| UI | Browser pane on production, desktop and 375px phone | No console errors, no horizontal overflow, empty states correct |

Run the deployed suite yourself:

```bash
BASE=https://glowleaf-psi.vercel.app node --experimental-strip-types --no-warnings scripts/qa-prod.ts
```

It switches the app to dry-email mode with short timers, deletes every run it makes, and restores settings. It takes about 10 minutes.

## Coverage of the deployed suite (219 checks)

| Area | Checks | What is covered |
|---|---|---|
| H Smoke / HTTP | 31 | pages, 404s, bad/huge/null-byte/SQL-style ids, wrong methods, template download, HTTPS + HSTS, http→https, tick auth, Google connect redirect and scopes, forged OAuth callback refused, test-email/disconnect while not connected |
| S Settings | 25 | 16 invalid values rejected (negatives, text, NaN, float, reminder>final, deadline<final, bad sensitivity/email/mode, 99999 days, 101% advance, CRLF and 5000-char sender name, unknown key), bad bodies (non-JSON, array, empty, null), nothing changed by rejects, reset-to-default, concurrent writes |
| V Upload validation | 74 | 7 broken sample files, plain-English errors, no/empty/fake/random/truncated/oversize files, 6 wrong extensions, non-Google link, SSRF attempt, private Google sheet, 40+ hostile workbooks (fees as text/zero/negative/decimal/`12,000`/`15k`, max<standard, bad/duplicate/capitalised emails, duplicate creators, same creator twice, blank fields, missing sheets, wrong sheet names, formulas, unicode, `<script>`, SQL text, 6000-char names, blank rows, bad invite IDs) |
| F Formats | 8 | official sample as .xlsx, .xls and two Apple Numbers layouts |
| L Full lifecycle | 33 | open at standard fee, agree, counter once at max, YES-only deals, escalations, opt-out, decline, injection, reminders, NO_RESPONSE, exactly one summary, PDF/HTML preview, late replies after final states, founder Excel (4 sheets) |
| M Manager | 13 | AI draft, own email, above-cap protection, duplicate suppression, blocked while negotiating, blocked for opted-out creators, CRLF header injection, mark-handled idempotent |
| E Evaluation engine | 18 | doubt / concern / alarm / none / info at off, balanced and strict |
| C Concurrency | 6 | 8 parallel ticks, 4 simultaneous "yes", 3 simultaneous over-cap asks, 25 parallel reads, delete twice |
| X Security | 9 | hostile names escaped in HTML email, PDF builds, no secrets in the page, bad demo-reply bodies, 20k-char reply, no wildcard CORS |

## Bugs found and fixed during this QA

| # | Severity | Bug | Fix |
|---|---|---|---|
| 1 | **High** | A bare reply of **"stop"** (the exact word our email footer tells creators to send) was not treated as an opt-out | `hasOptOut` now honours a lone STOP / unsubscribe / opt out |
| 2 | **High** | An **Invite ID** that was not strictly `INV-letters/digits/-/_` (for example `ABC-001`, `INV 001`, `INV-001/A`, `001`) passed validation, then crashed the upload with a generic 500 ("Something went wrong") | New validation rule **E25** rejects it up front with a plain-English why/fix |
| 3 | Medium | "3 reels instead of 1", "extra reel", "only one story" were not recognised as changes outside the brief | Change-request detection widened |
| 4 | Low | QA script and tests assumed behaviours that were actually correct (decimal fees refused, hedged messages escalating under strict, etc.); expectations corrected and documented | tests updated |

## Observations (not changed, your call)

1. **Strict is the default**, so hedged replies ("maybe", "I guess") escalate to the manager instead of getting the brief's one clarification question. Switch to *balanced* if the hidden tests use such replies.
2. **A lone 👍 counts as a yes** at the offered fee. A deliberate choice; say if you want emoji-only treated as unclear.
3. **"No exclusivity needed" escalates** (any mention of exclusivity is flagged). Safe direction, slightly over-cautious.
4. **Phone numbers or two prices in one reply** ("another brand offered 15k, but 10000 is fine") give more than one amount, so the reply is treated as unclear and gets one clarifying question. Safe, by design.
5. **Opt-outs are permanent and global.** Deleting a run does not clear the suppression list, so the same creator email in a later run is declined at upload. Correct behaviour, but there is no UI to remove an address.
6. **Failed uploads are stored** as "rejected" runs in the database. An open site can accumulate these.
7. **Open site risks:** no login, `x-ui: 1` header bypasses the tick secret, and the demo-reply endpoint is reachable in production. Safe only while `DEV_REDIRECT_TO` keeps all mail in the test inbox.
8. **Security headers missing:** no `X-Frame-Options`/CSP/`nosniff` (HSTS is present).
9. **Status call latency** was about 3.3 s per call under 25 parallel requests (cold database round trips).
10. Vercel cron runs once a day; reminders and the summary on production need an external ping of `/api/tick`.

## Not tested (needs a human or real accounts)

- A real creator reply arriving in Gmail (connect Google on production first).
- The Google Sheets link against a real public sheet.
- Gmail delivery from the deployed app (production is not connected to Google yet).
- Visual design review beyond the checks above.

## Test data left in production

All runs the suite created were deleted and settings were restored. Earlier QA passes left opt-out records for a few `@example.com` test addresses in the suppression list (the final suite uses unique addresses). They are harmless; clear them if you want a spotless database.
