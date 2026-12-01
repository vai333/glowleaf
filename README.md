# GlowLeaf: creator outreach

Upload one Excel roster. Glowleaf emails every creator, negotiates inside the approved fee range, escalates anything outside the brief, and sends the manager one `Creator outreach summary` once every invitation is accounted for. Next.js on Vercel, Neon Postgres, and **your own Gmail account (Google OAuth)** for sending and receiving email.

## For the founder
**Download founder summary (Excel)** in the Run section gives one workbook to forward: a one-page *Founder summary* (outcome counts, confirmation rate, money committed, how far below the approved maximums, deals above a maximum which must be 0, time to finish, emails sent, open escalations, plain takeaways), a *Creators* sheet (every creator, status, fees, reason, last activity), an *Exceptions* sheet (every non-confirmed creator with the reason in plain words) and *Payments to plan* (agreed fee, advance, balance, due dates from your payment terms). Totals are live Excel formulas. It works while a run is still going (a snapshot).

## When something is outside the brief (the manager's call)
For an escalated invitation (and any settled one) the drawer has **Reply to the creator**: choose how to respond (agree / decline politely / ask for details / my own terms), optionally add notes, then either press **Write it with AI** for a first draft or write your own. You always review and edit before **Send**. Guardrails: the subject always starts with the invite ID; nothing can be sent while GlowLeaf is still talking to that creator, to someone who opted out, or to a bounced address; a rupee amount above the creator's approved maximum needs an explicit confirmation; a double click never sends twice; the AI draft is only used if its numbers come from your notes or the offer on file (otherwise a built-in starter draft is used). Replies to the manager's email go to the manager's own inbox.

## The emails creators get
- **Designed, not text-heavy:** a branded HTML email (leaf logo, one-line intro, a fact card with the deliverable, post-by date, fee and payment terms, a one-tap **Accept** button, three short steps) plus a short plain-text twin. Dynamic text is HTML-escaped; the logo travels inline.
- **An email-writer agent** writes only the personal lines (intro, nudge, thank-you). It never writes numbers or terms: its output must pass strict rules (no digits, money words, exclusivity/usage talk, promises, emoji, links) or the built-in hand-written line is used. Needs `OPENROUTER_API_KEY`; without one the built-in writer is used. Switch it off in Settings (AI helpers).
- **A PDF agreement is attached** to the offer, the confirm-your-fee email and the final-offer email (what to do, deadline, fee, payment terms, content rules, how to accept), and a **confirmed** version to the confirmation email. Payment days, advance % and live-days are editable in Settings. These are standard template terms: have them reviewed before real use.
- Preview any sent email or open its PDF from the invitation drawer.

## What counts as a deal
A creator **clearly saying yes** is a deal at the fee in our email and agreement: "Yes", "OK, I'll do it", "I agree to the terms", "Sounds good, count me in", or "Yes, Rs 14,000". It is NOT a deal if the same message asks a question, hedges ("maybe", "not sure"), sets a condition, or refuses. Code vetoes a doubtful "yes" even if the AI says yes. An ask for a different fee is agreed within the approved range and then confirmed with a clear yes.

## Accepted inputs
Excel (`.xlsx`, `.xls`), Apple Numbers (`.numbers`), or a Google Sheets share link (set to "Anyone with the link: Viewer"). All three are normalised to the same workbook before validation, so the rules and errors are identical. `.xlsm` (macros) and CSV are refused with a clear message. Max 8 MB. Column names are matched loosely (`creator_id`, `Creator ID`, `standard_fee`, ...); `Product` is optional (the campaign names the product).

## How it works (one paragraph)
Upload -> validate everything (any problem = nothing is sent, errors shown in the app) -> openers queued in an outbox and sent at the creator's standard fee -> creator replies come back to the connected Gmail (private `+tag` address) -> GlowLeaf reads the inbox, matches only its own conversations, strip quoted text, the AI only *reads* the reply into structured data, and `lib/domain/decide.ts` (plain, unit-tested code) decides the fee and next step. A one-minute `/api/tick` runs reminders, no-response timeouts, the hard deadline and the summary.

**Money is decided by code, never by the AI.** The AI never sees the max fee; every amount must literally appear in the creator's new text; any doubt becomes "unclear".

## Timeline per run (defaults)
reminder at 40 min -> silent creators = `NO_RESPONSE` at 90 min -> hard force-resolve at 105 min -> summary right after. Change with `REMINDER_WAIT_SECONDS`, `FINAL_WAIT_SECONDS`, `RUN_DEADLINE_SECONDS` (e.g. 15/40/70 for a demo).

## Decisions baked in
| Situation | Behaviour |
|---|---|
| Ask within `(standard, max]` | agree, ask for a clear "YES, Rs X"; confirmed only after that yes (an outright "yes, I'll do it for 14k" confirms immediately) |
| Ask below standard | confirmed at their lower figure, flagged |
| Ask above max | counter once at max; still above -> polite decline |
| Range / "per reel" / "+GST" / foreign currency / several numbers | one clarifying question, never guessed |
| Bare "yes" with no number | confirmed only if our last email stated one specific fee and asked for a yes; else clarify once |
| Unclear twice | `DECLINED` |
| Exclusivity / ad rights / conditions / deliverable changes | `ESCALATED`: neutral holding reply to the creator + `ESCALATION [INV-xxx]` to the manager |
| Opt-out | zero emails ever (global suppression list), shown as `DECLINED \| -` |
| Hard bounce | `NO_RESPONSE \| -` immediately |
| Summary | one email per manager, lines only: `INV-001 \| CONFIRMED \| 12000`; spelling follows the brief (`NO_RESPONSE`, `-`) |
| Validation errors | in-app only (the manager only ever receives escalations + summary by email) |

## Local development
```bash
npm install
# local Postgres is a throwaway cluster in .pgdata (port 5544); production uses Neon
pg_ctl -D .pgdata -o "-p 5544 -k /tmp -c listen_addresses=127.0.0.1" -l .pgdata/server.log start
npm run db:migrate
npm run dev            # http://localhost:3800
npm test               # 31 unit tests: parsing, rules engine, validation
npm run samples        # regenerates ./samples (clean + broken rosters)
node scripts/e2e.mjs   # end-to-end: needs EMAIL_MODE=dry and timers 15/40/70
```
`EMAIL_MODE=dry` records emails without sending (Google is not needed). `DEV_REDIRECT_TO=you@x.com` sends every email to one inbox instead of the creator/manager.

## Owner setup for production
1. **Neon**: create a database, run `DATABASE_URL="<pooled url>" npm run db:migrate` once.
2. **Google (email)**: in [Google Cloud Console](https://console.cloud.google.com) create a project, turn on the **Gmail API**, configure the **OAuth consent screen** (External; while it is in *Testing*, add the manager's Gmail as a **test user**), then create an **OAuth client ID of type "Web application"** and add the redirect URI `https://<your-app>/api/google/callback` (and `http://localhost:3800/api/google/callback` for local). Paste the Client ID and Client secret in **Settings**, press **Connect Google**, tick both permissions (send email, read replies), and use **Send a test email to myself**.
3. **How replies come back:** every email carries a private reply address on the same inbox (`you+inv-001.<token>@gmail.com`; Gmail delivers it to you). GlowLeaf reads the connected Gmail inbox on every check and keeps **only** mail it can match to an invitation (private address, a Message-ID it sent, a conversation it started, or an `[INV-xxx]` subject). Everything else in the inbox is ignored and never stored. No webhook and no DNS are needed.
4. **Set `APP_SECRET`** (a long random value) in Vercel: it encrypts the saved Google token. Do not change it after connecting.
5. **Pinger**: cron-job.org (free) -> `POST https://<app>/api/tick` every minute with header `Authorization: Bearer <CRON_SECRET>`. `vercel.json` adds a daily backstop only (Vercel Hobby cron is daily).
5b. **Vercel env vars**: everything in `.env.example`. Optional `APP_PASSWORD` puts HTTP Basic auth on the dashboard.
7. Optional: `OPENROUTER_API_KEY` + `LLM_MODEL` for AI reading; without it a keyword reader is used (same safety rules apply).

## Test run log
See `scripts/e2e.mjs`: 37 checks covering validation, negotiation, escalation, opt-out, injection, reminders, exactly-one-summary and format.

## Evaluation engine (reading replies carefully)

Every reply is scanned for any hint of doubt, worry or trouble (`lib/domain/evaluate.ts`). Levels: info < doubt < concern < alarm.
Setting `Reading replies carefully` (env `EVAL_SENSITIVITY`): **strict** (default: doubt, concern and alarm all stop the automation and email the manager), **balanced** (concern and alarm stop; doubt is only noted), **off** (only alarm stops). Info (other offers, audience size) is never a stop. Noticed items appear on the dashboard and in the manager's escalation email ("What GlowLeaf noticed").
Note: strict escalates hedged replies ("maybe", "let me check") instead of sending the one clarification question; use balanced to follow the brief's clarification rule literally.
