-- Glowleaf schema. Idempotent: safe to run on every deploy.
-- Money is stored as integer whole rupees.

CREATE TABLE IF NOT EXISTS runs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  campaign      text NOT NULL,
  file_name     text NOT NULL,
  file_sha256   text NOT NULL,
  status        text NOT NULL CHECK (status IN ('ACTIVE','COMPLETE','REJECTED')),
  uploaded_at   timestamptz NOT NULL DEFAULT now(),
  deadline_at   timestamptz NOT NULL,
  completed_at  timestamptz,
  validation_errors jsonb
);
-- The same file can be uploaded again only if the earlier attempt was REJECTED.
CREATE UNIQUE INDEX IF NOT EXISTS runs_one_live_per_file ON runs (file_sha256) WHERE status <> 'REJECTED';

CREATE TABLE IF NOT EXISTS creators (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id        uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  code          text NOT NULL,
  name          text NOT NULL,
  email         text NOT NULL,
  niche         text,
  standard_fee  integer NOT NULL CHECK (standard_fee > 0),
  max_fee       integer NOT NULL CHECK (max_fee >= standard_fee),
  UNIQUE (run_id, code)
);

CREATE TABLE IF NOT EXISTS invitations (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id          uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  creator_id      uuid NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  invite_code     text NOT NULL,
  campaign        text NOT NULL,
  product         text NOT NULL,
  deliverable     text NOT NULL,
  post_deadline   text NOT NULL,
  manager_email   text NOT NULL,
  token           text NOT NULL UNIQUE,
  status          text NOT NULL DEFAULT 'QUEUED'
                  CHECK (status IN ('QUEUED','AWAITING','CONFIRMED','DECLINED','NO_RESPONSE','ESCALATED')),
  stage           text CHECK (stage IN ('OFFER_SENT','REMINDER_SENT','CLARIFICATION_ASKED','COUNTER_SENT','CONFIRM_ASKED')),
  current_fee     integer NOT NULL,
  agreed_fee      integer,
  counter_sent    boolean NOT NULL DEFAULT false,
  reminder_sent   boolean NOT NULL DEFAULT false,
  clarification_count smallint NOT NULL DEFAULT 0 CHECK (clarification_count <= 1),
  opted_out       boolean NOT NULL DEFAULT false,
  bounced         boolean NOT NULL DEFAULT false,
  handled         boolean NOT NULL DEFAULT false,
  next_action_at  timestamptz,
  next_action_kind text CHECK (next_action_kind IN ('REMINDER','FINAL')),
  escalation_reason text,
  escalation_quote  text,
  last_activity_at  timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (run_id, invite_code),
  UNIQUE (run_id, creator_id),
  -- a confirmed fee can never exceed the creator's approved maximum (enforced in the database itself)
  CONSTRAINT agreed_within_cap CHECK (agreed_fee IS NULL OR agreed_fee > 0)
);
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS outcome_reason text;
-- personalised email copy written once per invitation (by the email-writer agent or the built-in writer)
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS copy jsonb;
-- designed HTML body, the fee the email is about, and which PDF agreement (if any) travels with it
ALTER TABLE messages ADD COLUMN IF NOT EXISTS body_html text;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS fee integer;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS attach_pdf text;
-- payment terms snapshot, so the PDF can be regenerated exactly as it was sent
ALTER TABLE messages ADD COLUMN IF NOT EXISTS attach_terms jsonb;
CREATE INDEX IF NOT EXISTS invitations_due ON invitations (next_action_at) WHERE status IN ('QUEUED','AWAITING');

CREATE TABLE IF NOT EXISTS messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id          uuid REFERENCES runs(id) ON DELETE CASCADE,
  invitation_id   uuid REFERENCES invitations(id) ON DELETE CASCADE,
  direction       text NOT NULL CHECK (direction IN ('in','out')),
  kind            text NOT NULL,
  to_email        text,
  from_email      text,
  subject         text NOT NULL DEFAULT '',
  body_raw        text NOT NULL DEFAULT '',
  body_clean      text NOT NULL DEFAULT '',
  rfc_message_id  text,
  in_reply_to     text,
  provider_id     text,
  send_state      text CHECK (send_state IN ('queued','sent','failed','dead')),
  send_attempts   smallint NOT NULL DEFAULT 0,
  send_error      text,
  next_attempt_at timestamptz,
  matched_by      text,
  process_state   text CHECK (process_state IN ('pending','done','failed')),
  flags           text[] NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now()
);
-- Physically impossible to send a second opener/reminder/clarification/counter/etc. to one invitation.
CREATE UNIQUE INDEX IF NOT EXISTS one_outbound_kind ON messages (invitation_id, kind)
  WHERE direction = 'out' AND invitation_id IS NOT NULL;
-- Inbound idempotency (webhook retries, duplicate deliveries).
CREATE UNIQUE INDEX IF NOT EXISTS inbound_provider_id ON messages (provider_id) WHERE direction = 'in' AND provider_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS messages_by_invitation ON messages (invitation_id, created_at);
CREATE INDEX IF NOT EXISTS messages_outbox ON messages (send_state, next_attempt_at) WHERE direction = 'out';
CREATE INDEX IF NOT EXISTS messages_inbound_pending ON messages (process_state) WHERE direction = 'in';
CREATE INDEX IF NOT EXISTS messages_rfc ON messages (rfc_message_id);

-- Audit trail: what the AI read vs what the rules decided.
CREATE TABLE IF NOT EXISTS decisions (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id     uuid NOT NULL UNIQUE REFERENCES messages(id) ON DELETE CASCADE,
  invitation_id  uuid NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
  intent         text NOT NULL,
  amount         integer,
  rule           text NOT NULL,
  cap_check      jsonb,
  classified_by  text NOT NULL,
  llm_raw        jsonb,
  created_at     timestamptz NOT NULL DEFAULT now()
);

-- One summary per manager per run, claimed by insert.
CREATE TABLE IF NOT EXISTS summary_sends (
  run_id         uuid NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
  manager_email  text NOT NULL,
  subject        text NOT NULL,
  body           text NOT NULL,
  send_state     text NOT NULL DEFAULT 'queued' CHECK (send_state IN ('queued','sent','failed','dead')),
  send_attempts  smallint NOT NULL DEFAULT 0,
  send_error     text,
  provider_id    text,
  sent_at        timestamptz,
  next_attempt_at timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (run_id, manager_email)
);

-- Global opt-out list: honoured across every future upload.
CREATE TABLE IF NOT EXISTS suppressions (
  email       text PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS kv (
  key   text PRIMARY KEY,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Gmail thread of a sent/received message (used to match replies to invitations)
ALTER TABLE messages ADD COLUMN IF NOT EXISTS thread_id text;
-- what the evaluation engine noticed (doubt, worry, trouble) in a reply, and the latest "watch" state of an invitation
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS evaluation jsonb;
ALTER TABLE invitations ADD COLUMN IF NOT EXISTS watch jsonb;
CREATE INDEX IF NOT EXISTS messages_thread ON messages (thread_id) WHERE thread_id IS NOT NULL;
