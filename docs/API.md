# Glowleaf API contract (UI <-> backend)

All JSON. Money = integer rupees. Times = ISO-8601 UTC strings. UI shows IST (Asia/Kolkata).

## Status vocabulary
Invitation `status`: `QUEUED | AWAITING | CONFIRMED | DECLINED | NO_RESPONSE | ESCALATED`
(`CONFIRMED/DECLINED/NO_RESPONSE/ESCALATED` are terminal; `QUEUED/AWAITING` = "in progress").
Invitation `stage` (only meaningful while AWAITING; else null):
`OFFER_SENT | REMINDER_SENT | CLARIFICATION_ASKED | COUNTER_SENT | CONFIRM_ASKED`
UI labels: Offer sent / Reminder sent / Clarification asked / Counter sent (final offer) / Awaiting your YES (we asked creator to confirm a fee).
Run `status`: `ACTIVE | COMPLETE | REJECTED` (REJECTED = validation failed, nothing sent).

## Endpoints

### GET /api/status
`{ demoMode: boolean, mailFrom: string, sandboxSender: boolean, inboundConfigured: boolean, llm: "openrouter"|"fallback", devRedirect: string|null, lastTickAt: string|null, serverTime: string, timers:{reminderSeconds,finalSeconds,deadlineSeconds} }`

### GET /api/runs
`{ runs: [ { id, campaign, fileName, status, uploadedAt, deadlineAt, total, counts } ] }` newest first.

### GET /api/runs/[id]
```
{
 run: { id, campaign, fileName, status, managerEmails: string[], uploadedAt, deadlineAt, completedAt: string|null,
        summarySentAt: string|null, summaries: [{managerEmail, sentAt}] },
 counts: { CONFIRMED, DECLINED, NO_RESPONSE, ESCALATED, IN_PROGRESS },   // IN_PROGRESS = QUEUED+AWAITING
 committed: number,           // sum of agreed fees of CONFIRMED
 nextCheckAt: string|null,    // earliest next_action_at among in-progress
 invitations: [{
   id, inviteCode, creatorName, creatorEmail, niche, product, deliverable, postDeadline,
   status, stage, standardFee, maxFee, currentFee, agreedFee: number|null, optedOut: boolean,
   nextAction: { text: string, at: string } | null,       // deterministic text e.g. "Mark No response if still silent"
   escalationReason: string|null, escalationQuote: string|null, lastActivityAt: string|null
 }],
 unmatched: [{ id, fromEmail, subject, snippet, receivedAt }]   // replies we could not match; "Needs review"
}
```

### GET /api/invitations/[id]
```
{ invitation: <same shape as above + campaign, managerEmail>,
  messages: [{ id, direction: "in"|"out", kind, subject, body, at, sendState: "queued"|"sent"|"failed"|null, matchedBy: string|null, flags: string[] }],  // oldest first
  decisions: [{ id, messageId, intent, amount: number|null, rule: string, capCheck: {ask:number|null, standard:number, max:number, ok:boolean}|null, decidedBy: "rules", classifiedBy: "ai"|"keywords", at }] }
```

### POST /api/upload   (multipart/form-data, field `file`)
- 200 `{ ok: true, runId: string, warnings: string[] }`  (openers are queued and sent by the worker; upload never sends inline)
- 422 `{ ok: false, errors: [{ code, sheet, row: number|null, field: string|null, message }] }` — nothing sent
- 409 `{ ok: false, duplicate: true, runId, message }` — identical file already uploaded
- 400/413 `{ ok: false, errors:[...] }` for wrong type/too big.

### GET /api/template  → downloads glowleaf-roster-template.xlsx

### POST /api/tick   (header `x-ui: 1` allowed from the dashboard; external pinger uses `Authorization: Bearer $CRON_SECRET`)
Runs the worker once. Returns `{ ok, processed: {...} }`.

### POST /api/demo/reply   JSON `{ invitationId: string, text: string, fromEmail?: string }`
Simulates a creator reply through the real pipeline. `{ ok, messageId }`.

### POST /api/inbound/attach  JSON `{ inboundId: string, invitationId: string }`   (resolve a "Needs review" reply)

### POST /api/invitations/[id]/handled   `{ ok }`  mark an escalation handled (display-only flag, status stays ESCALATED)

### POST /api/runs/[id]/delete  → `{ ok }`

---
## Added: fixing problems on the website, plain-language reasons

### Upload failures now come explained, with an editable copy
`POST /api/upload` (file or `sheetUrl`) failure (422/500):
`{ ok:false, errors:[{ code, sheet, row, field, message, table:'creators'|'invitations'|null, where, why, fix }], draft: null | { creators:{headers,rows:[{row,cells}],found}, invitations:{...} } }`
`where` = "Invitations list, row 4, \"Creator\""; `why` = why GlowLeaf needs it fixed; `fix` = what to do. `row` matches `draft.*.rows[].row`.

### POST /api/upload/fix  (JSON)
`{ creators:{rows:[{row:number|null,cells:string[]}]}, invitations:{rows:[...]}, label?:string }`
Edited cells go through exactly the same validation as a file. Same responses as `/api/upload` (200 run created, 409 duplicate, 422 still has problems + a fresh `draft`). Cell order: Creators = Creator ID, Name, Email, Niche, Standard Fee, Max Approved Fee; Invitations = Invite ID, Creator, Campaign, Product, Deliverable, Posting Deadline, Brand Manager Email.

### Plain-language reasons
- invitation: `reason: string|null` (what happened and why, in simple words), `deliveryProblem: string|null` (an email could not be sent, with how to fix it)
- run detail: `deliveryProblems: [{ inviteCode, creatorName, text }]`
- thread message: `sendProblem: string|null`

### Settings (editable, stored in the database)
`GET /api/settings`, `PUT /api/settings` (partial; `null` resets a field; keys are write-only).


---
## Changed: email goes through the manager's Google (Gmail) account

- `GET /api/status` -> `google: { configured, connected, email, connectedAt, problem, redirectUri }`; removed `mailFrom`, `sandboxSender`, `inboundConfigured`.
- `GET/PUT /api/settings`: values `senderName`, `googleClientId`; secrets `googleClientSecret`, `openrouterKey`. Removed `mailFrom`, `inboundDomain`, `resendKey`, `webhookSecret`.
- `GET /api/google/connect` (browser redirect to Google), `GET /api/google/callback` (Google returns here), `POST /api/google/disconnect`, `POST /api/google/test-email` -> `{ ok, message }`.
- Removed: `POST /api/webhooks/resend`.
- Invitation detail `replyAddress` is the private `you+inv-001.<token>@gmail.com` address (or null when Google is not connected).
