// Shared by "upload a file" and "fix it on the website": validate everything, then (only if
// perfect) create the run. A failure never sends anything and always comes back explained,
// together with an editable copy of the data so it can be fixed in place.

import { createHash } from "node:crypto";
import { extractDraft } from "../excel/draft.ts";
import { explainAll } from "../excel/explain.ts";
import { validateWorkbook, type VError } from "../excel/validate.ts";
import { createRun, recordRejectedRun } from "./engine.ts";

export type IntakeResult = { status: number; body: Record<string, unknown>; runId?: string };

export async function intake(buf: Buffer, o: { displayName: string; recordRejected: boolean }): Promise<IntakeResult> {
  let v: Awaited<ReturnType<typeof validateWorkbook>>;
  try {
    v = await validateWorkbook(buf, o.displayName.replace(/\.[^.]+$/, "") + ".xlsx");
  } catch {
    v = { ok: false, errors: [{ code: "E03", sheet: null, row: null, field: null, message: "The file could not be read." }] };
  }

  if (!v.ok) {
    const sha = createHash("sha256").update(buf).digest("hex");
    if (o.recordRejected) {
      try {
        await recordRejectedRun(v.errors, o.displayName, sha);
      } catch {}
    }
    return { status: 422, body: { ok: false, errors: explainAll(v.errors), draft: await extractDraft(buf) } };
  }

  // Duplicate detection looks at the data itself, so an edited copy of a file is recognised too.
  const sha = createHash("sha256").update(JSON.stringify({ c: v.data.creators, i: v.data.invitations })).digest("hex");
  let r: Awaited<ReturnType<typeof createRun>>;
  try {
    r = await createRun(v.data, o.displayName, sha);
  } catch {
    const e: VError = { code: "E99", sheet: null, row: null, field: null, message: "Something went wrong while saving the run. Nothing was sent." };
    return { status: 500, body: { ok: false, errors: explainAll([e]), draft: await extractDraft(buf) } };
  }
  if (!r.ok && r.kind === "duplicate") {
    return {
      status: 409,
      body: { ok: false, duplicate: true, runId: r.runId, message: "This exact list was already uploaded, so GlowLeaf opened that run instead. Nobody was emailed twice." },
    };
  }
  if (!r.ok && r.kind === "overlap") {
    const e: VError = {
      code: "E23",
      sheet: null,
      row: null,
      field: null,
      message: `These creators are already being contacted in another active run: ${r.emails.join(", ")}. Nothing was sent.`,
    };
    return { status: 422, body: { ok: false, errors: explainAll([e]), draft: await extractDraft(buf) } };
  }
  if (!r.ok) return { status: 500, body: { ok: false, errors: [] } };
  return { status: 200, body: { ok: true, runId: r.runId, warnings: v.data.warnings }, runId: r.runId };
}
