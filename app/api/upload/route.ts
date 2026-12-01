import { after } from "next/server";
import { cfg } from "@/lib/config";
import { json } from "@/lib/http";
import { convertUploaded, fetchGoogleSheet } from "@/lib/excel/convert";
import { explainAll } from "@/lib/excel/explain";
import { kick } from "@/lib/orchestrate/engine";
import { intake } from "@/lib/orchestrate/intake";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const oneError = (code: string, message: string) => explainAll([{ code, sheet: null, row: null, field: null, message }]);

export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ ok: false, errors: oneError("E03", "No file was received. Nothing was sent.") }, 400);
  }
  const file = form.get("file");
  const sheetUrl = String(form.get("sheetUrl") ?? "").trim();

  // Three ways in: Excel (.xlsx/.xls), Apple Numbers (.numbers), or a Google Sheets link.
  let conv: Awaited<ReturnType<typeof fetchGoogleSheet>>;
  let displayName: string;
  if (file instanceof File && file.size === 0) {
    return json(
      {
        ok: false,
        errors: oneError(
          "E03",
          `"${file.name}" arrived empty. If it is a Numbers document saved as a folder/package, open it in Numbers and choose File > Export To > Excel, or share it as a Google Sheet. Nothing was sent.`,
        ),
      },
      422,
    );
  }
  if (file instanceof File) {
    if (file.size > cfg().maxFileBytes) return json({ ok: false, errors: oneError("E02", "The file is larger than 8 MB. Nothing was sent.") }, 413);
    conv = convertUploaded(Buffer.from(await file.arrayBuffer()), file.name);
    displayName = file.name; // keep the manager's own filename
  } else if (sheetUrl) {
    conv = await fetchGoogleSheet(sheetUrl);
    displayName = conv.ok ? conv.fileName : "Google Sheet";
  } else {
    return json({ ok: false, errors: oneError("E03", "No file or Google Sheets link was received. Nothing was sent.") }, 400);
  }
  if (!conv.ok) return json({ ok: false, errors: explainAll(conv.errors) }, 422);

  const r = await intake(conv.buffer, { displayName, recordRejected: true });
  if (r.runId) after(async () => void (await kick())); // send the openers right away; the 1-minute tick keeps things moving
  return json(r.body, r.status);
}
