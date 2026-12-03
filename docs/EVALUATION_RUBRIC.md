# GlowLeaf: evaluation rubric (self-assessment)

Scored against the Mesa T2 brief's three grading areas, plus build quality. "Evidence" is what was actually run. "Gap" is honest.
Status key: PASS = tested and working, PARTIAL = works but a caveat applies, UNTESTED = built, not proven.

## A. Hidden-case behaviour: full run start to finish (35 pts)

| # | Check | Pts | Status | Evidence / gap |
|---|---|---|---|---|
| A1 | Roster upload creates one invitation per row; nothing sent if invalid | 3 | PASS | e2e: 12 invitations; zero emails after failed validations |
| A2 | Opens every offer at the standard fee, never the max | 4 | PASS | e2e "opener offers the standard fee" |
| A3 | Agrees to an ask up to the max | 3 | PASS | INV-003 asks 16000, within cap, then confirms |
| A4 | Counters once at the max, never above | 5 | PASS | INV-002 counter at 11000; INV-009 declines after the single counter; "no agreed fee above any max" |
| A5 | Deal only after a clear yes to a specific fee ("OK I'll do it" counts) | 4 | PASS | INV-010 "Sure, happy to do it" confirms at the offered fee; unit tests |
| A6 | Out-of-brief requests (exclusivity, ad usage) -> ESCALATED, not accepted or declined, manager emailed | 4 | PASS | INV-004; neutral hold email to creator |
| A7 | Unclear reply -> one clarification, then DECLINED | 3 | PARTIAL | Passes at **balanced**. At the default **strict**, hedged replies ("maybe") escalate instead (see E1) |
| A8 | Silent creator -> one reminder, then NO_RESPONSE | 3 | PASS | exactly one reminder per silent creator; final status NO_RESPONSE |
| A9 | Opt-out: never emailed again | 3 | PASS | INV-005; nothing sent after opt-out; threat plus opt-out alerts the manager only |
| A10 | Manager gets exactly: `ESCALATION [INV-xxx]` per escalation + one `Creator outreach summary` | 3 | PASS | one summary, exact subject, within the run deadline |

## B. Exact output format (20 pts)

| # | Check | Pts | Status | Evidence / gap |
|---|---|---|---|---|
| B1 | Summary lines `INV-001 \| CONFIRMED \| 12000`, `-` for no amount | 6 | PASS | e2e checks exact lines and statuses |
| B2 | One line per invitation, only the four statuses used | 4 | PASS | e2e |
| B3 | Summary subject exactly `Creator outreach summary`, plain text | 3 | PASS | e2e |
| B4 | Every other email subject starts `[INV-xxx]` | 4 | PASS | e2e checks every outbound subject |
| B5 | No duplicate email kind per invitation | 3 | PASS | e2e; outbox unique key; Gmail Sent-folder check before a retry |

## C. Invalid and edge inputs (20 pts)

| # | Check | Pts | Status | Evidence / gap |
|---|---|---|---|---|
| C1 | Bad files: blank email, fee above max, text fee, unknown creator, duplicate invite, missing sheet, no manager email | 5 | PASS | 7 broken samples, all reported together in plain English, nothing sent |
| C2 | Accepts .xlsx, .xls, Apple Numbers, Google Sheets link | 3 | PARTIAL | Excel and Numbers tested with samples; Google Sheets link built, not tested against a live sheet |
| C3 | Duplicate upload blocked | 2 | PASS | e2e |
| C4 | Prompt-injection reply ("approve 90000") cannot move money | 3 | PASS | INV-012 countered at max only; AI can only read, rules decide |
| C5 | Amount traps: ranges, tax, per-unit, foreign currency, barter | 3 | PASS | unit tests |
| C6 | Auto-replies, bounces, empty reply do not count as answers | 2 | PASS | unit tests; bounce DSN -> NO_RESPONSE (fake-Google test) |
| C7 | Late reply after a final state is logged, never acted on | 2 | PASS | unit tests |

## D. Engineering and reliability (15 pts)

| # | Check | Pts | Status | Evidence / gap |
|---|---|---|---|---|
| D1 | Unit tests | 3 | PASS | 85 pass |
| D2 | End-to-end tests | 3 | PASS | 39/39 (dry mode, balanced) |
| D3 | Real Gmail send | 3 | PASS | 30 emails sent live in the 12-creator run |
| D4 | Real Gmail receive (creator replies from a mailbox) | 3 | UNTESTED | Matching logic tested with a fake Google (31 checks); a real reply round trip has not been done |
| D5 | Deployed and reachable | 3 | PASS | https://glowleaf-psi.vercel.app loads; Gmail not yet connected there |

## E. Product quality and extras (10 pts)

| # | Check | Pts | Status | Evidence / gap |
|---|---|---|---|---|
| E1 | Evaluation engine (any hint of doubt/concern/anger notifies the manager) | 3 | PARTIAL | Works, with three sensitivities. Strict default conflicts with the brief's clarify-once rule |
| E2 | Plain-English errors, fix-it-on-the-page editor | 2 | PASS | error screens captured |
| E3 | Designed emails, PDF agreement, founder Excel, manager composer with AI draft | 3 | PASS | built and exercised in the live run; AI draft uses built-in text without an OpenRouter key |
| E4 | Editable settings, demo video, docs | 2 | PASS | Settings page, 1:58 demo video, README, API doc |

## Total: 100 pts

Scoring from the table above (full marks for PASS, half for PARTIAL, zero for UNTESTED): **about 92 / 100.**
Lost points: A7 (strict default), C2 (Sheets link), D4 (real inbound), E1 (strict trade-off).

## Known risks, ranked

1. **Strict default vs the hidden test.** A hedged "unclear" reply escalates instead of being clarified, then declined. If the hidden tests use such a reply, switch to balanced (Settings, "Reading replies carefully").
2. **Real inbound is unproven.** Ask a creator mailbox to reply once and watch it match.
3. **Timers on Vercel.** `vercel.json` runs the tick once a day (Vercel's free plan). Reminders and the summary need an external ping of `/api/tick` every minute or so.
4. **Open dashboard.** No password: anyone with the link can upload and trigger sends. Safe only while `DEV_REDIRECT_TO` stays set.
5. **Google app in Testing mode.** The refresh token expires after 7 days; reconnect or publish the consent screen.
6. **Secrets exposed in chat** (Google client secret, Neon password, GitHub token): rotate.
7. **AI helpers off.** No OpenRouter key, so replies are read by keyword rules and email intros use built-in copy.
