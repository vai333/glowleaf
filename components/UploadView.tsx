"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { postJson, request } from "@/lib/ui/api";
import type { Draft, DraftRow, TableKey, UploadError } from "@/lib/ui/types";
import { Alert, ArrowRight, Download, ShieldCheck, Upload } from "./Icons";
import { FixEditor, type EditorHandle } from "./FixEditor";
import { GoogleNotice } from "./GoogleNotice";

type Phase = "idle" | "uploading";
type UploadReply = {
  ok: boolean;
  runId?: string;
  errors?: UploadError[];
  draft?: Draft | null;
  duplicate?: boolean;
  message?: string;
};

const ACCEPT = ".xlsx,.xls,.numbers,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel";
const SUPPORTED = /\.(xlsx|xls|numbers)$/i;

function size(n: number) {
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
}
function csvEscape(v: string) {
  return `"${v.replace(/"/g, '""')}"`;
}

const GROUPS: { key: TableKey | "file"; title: string }[] = [
  { key: "creators", title: "Creators list" },
  { key: "invitations", title: "Invitations list" },
  { key: "file", title: "The file itself" },
];

export function UploadView() {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const editor = useRef<EditorHandle>(null);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [errors, setErrors] = useState<UploadError[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [version, setVersion] = useState(0);
  const [dup, setDup] = useState<{ runId: string; message: string } | null>(null);
  const [fail, setFail] = useState<string | null>(null);
  const [link, setLink] = useState("");

  function clearMessages() {
    setDup(null);
    setFail(null);
  }

  function reset() {
    setLink("");
    setFile(null);
    setErrors(null);
    setDraft(null);
    clearMessages();
    if (input.current) input.current.value = "";
  }

  /** One place that understands every reply from /api/upload and /api/upload/fix. */
  function apply(r: { ok: boolean; status: number; data: UploadReply | null }) {
    const d = r.data;
    if (r.ok && d?.ok && d.runId) {
      router.push(`/run/${d.runId}`);
      return;
    }
    if (r.status === 409 && d?.runId) {
      setDup({ runId: d.runId, message: d.message ?? "This exact list has already been uploaded." });
      return;
    }
    if (d?.errors?.length) {
      setErrors(d.errors);
      setDraft(d.draft ?? null);
      setVersion((v) => v + 1);
      return;
    }
    setFail(d?.message ?? `The upload didn't go through (error ${r.status}). Nothing was sent. Please try again.`);
  }

  async function upload(f: File | null, url: string) {
    setPhase("uploading");
    clearMessages();
    try {
      const fd = new FormData();
      if (f) fd.append("file", f);
      else fd.append("sheetUrl", url);
      apply(await request<UploadReply>("/api/upload", { method: "POST", body: fd }));
    } catch {
      setFail("We couldn't reach the server. Nothing was sent. Please check your connection and try again.");
    } finally {
      setPhase("idle");
    }
  }

  function pick(f: File | null | undefined, autoUpload = false) {
    clearMessages();
    if (!f) return;
    if (!SUPPORTED.test(f.name)) {
      setFile(null);
      setFail(`"${f.name}" isn't a supported file. Please upload Excel (.xlsx or .xls), Apple Numbers (.numbers), or paste a Google Sheets link. Nothing was sent.`);
      return;
    }
    setFile(f);
    if (autoUpload) upload(f, "");
  }

  async function start() {
    const url = link.trim();
    if (!file && !url) return;
    await upload(file, url);
  }

  async function submitFix(rows: { creators: DraftRow[]; invitations: DraftRow[] }) {
    setPhase("uploading");
    clearMessages();
    try {
      apply(await postJson<UploadReply>("/api/upload/fix", { creators: { rows: rows.creators }, invitations: { rows: rows.invitations }, label: file?.name }));
    } catch {
      setFail("We couldn't reach the server, so nothing was checked or sent. Your edits are still here. Please try again.");
    } finally {
      setPhase("idle");
    }
  }

  function downloadReport() {
    if (!errors) return;
    const rows = [
      ["Code", "Where", "Problem", "Why it matters", "How to fix it"],
      ...errors.map((e) => [e.code, e.where ?? [e.sheet, e.row ? `row ${e.row}` : "", e.field].filter(Boolean).join(", "), e.message, e.why ?? "", e.fix ?? ""]),
    ];
    const csv = rows.map((r) => r.map(csvEscape).join(",")).join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "glowleaf-upload-problems.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const hasProblems = !!errors?.length;
  const busy = phase === "uploading";

  const linkForm = (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        start();
      }}
      className="linkform"
    >
      <label className="sr-only" htmlFor="sheet-link">
        Google Sheets link
      </label>
      <input
        id="sheet-link"
        type="url"
        inputMode="url"
        className="input"
        placeholder="Or paste a Google Sheets link (anyone with the link can view)"
        value={link}
        onChange={(e) => setLink(e.target.value)}
      />
      <button className="btn quiet" type="submit" disabled={busy || !link.trim()}>
        {busy ? "Checking…" : "Use this link"} <ArrowRight size={16} />
      </button>
    </form>
  );

  return (
    <div className="page">
      <GoogleNotice />
      <p className="eyebrow">Creator outreach</p>
      <h1 className="headline">
        Lock creators
        <br />
        <span className="accent">in a day.</span>
      </h1>
      <p className="lede">
        Upload your roster once. GlowLeaf emails every creator, negotiates inside your approved fees, and tells you once
        when everyone is confirmed or accounted for.
      </p>

      {hasProblems ? (
        <>
          <section className="problems reveal" aria-live="polite">
            <h2 className="title">
              We found {errors!.length} {errors!.length === 1 ? "problem" : "problems"}.
              <br />
              <span className="accent">Nothing was sent.</span>
            </h2>
            <div className="reassure">
              <ShieldCheck size={24} />
              <span>No creator has been emailed. Fix the items below, here on this page or in your own file, and check again.</span>
            </div>

            {GROUPS.map((g) => {
              const list = errors!.filter((e) => (g.key === "file" ? !e.table : e.table === g.key));
              if (!list.length) return null;
              return (
                <div key={g.key} className="pgroup">
                  <h3>
                    {g.title} <span className="fx-count">{list.length}</span>
                  </h3>
                  {list.map((e, i) => (
                    <article key={`${e.code}-${e.row}-${e.field}-${i}`} className="pcard">
                      <div className="ptop">
                        <span className="where">{e.where ?? "The whole file"}</span>
                        <span className="code">{e.code}</span>
                      </div>
                      <p className="what">{e.message}</p>
                      {e.why && (
                        <p>
                          <b>Why it matters:</b> {e.why}
                        </p>
                      )}
                      {e.fix && (
                        <p className="howto">
                          <b>How to fix it:</b> {e.fix}
                        </p>
                      )}
                      {draft && e.table && (
                        <button type="button" className="btn small quiet" onClick={() => editor.current?.focusCell(e.table as TableKey, e.row, e.field)}>
                          Go to this cell
                        </button>
                      )}
                    </article>
                  ))}
                </div>
              );
            })}

            <div className="altfix card solid">
              <div>
                <b>Prefer to fix it in your own file?</b>
                <p className="muted" style={{ fontSize: 14, marginTop: 4 }}>
                  Correct it in Excel, Numbers or Google Sheets, then upload the fixed file or paste the link. Either way, nothing goes out until the whole list is clean.
                </p>
              </div>
              <div className="altrow">
                <button className="btn primary" onClick={() => input.current?.click()} disabled={busy}>
                  <Upload size={16} /> Upload corrected file
                </button>
                <button className="btn quiet" onClick={downloadReport}>
                  <Download size={16} /> Download problem list
                </button>
                <button className="btn quiet" onClick={reset} disabled={busy}>
                  Start over
                </button>
              </div>
              {linkForm}
            </div>
          </section>

          {draft && (
            <FixEditor
              key={version}
              draft={draft}
              errors={errors!}
              busy={busy}
              onSubmit={submitFix}
              onStartOver={reset}
              editorRef={editor}
            />
          )}
        </>
      ) : (
        <div
          className={`dropzone${over ? " over" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            pick(e.dataTransfer.files?.[0]);
          }}
        >
          <div className="icon">
            <Upload size={24} />
          </div>
          <div className="big">
            Drop your creator list <span className="accent">here</span>
          </div>
          <p>Excel, Apple Numbers or Google Sheets, with a Creators sheet and an Invitations sheet.</p>

          {file ? (
            <div className="filecard">
              <div>
                <div className="fn">{file.name}</div>
                <div className="muted" style={{ fontSize: 13 }}>
                  {size(file.size)} · ready to check
                </div>
              </div>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <button className="btn small quiet" onClick={reset} disabled={busy}>
                  Remove
                </button>
                <button className="btn primary" onClick={start} disabled={busy}>
                  {busy ? "Checking…" : "Start outreach"} <ArrowRight size={16} />
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="row-actions">
                <button className="btn primary" onClick={() => input.current?.click()}>
                  <Upload size={16} /> Choose file
                </button>
                <a className="btn quiet" href="/api/template" download>
                  <Download size={16} /> Download template
                </a>
              </div>
              {linkForm}
            </>
          )}

          <p style={{ fontSize: 13, marginTop: 20 }}>
            Nothing is sent until you press <b>Start outreach</b>. If anything in the file is wrong, nobody gets emailed, and you can fix it right here.
          </p>
        </div>
      )}

      <input
        ref={input}
        type="file"
        accept={ACCEPT}
        className="sr-only"
        aria-label="Choose roster file"
        onChange={(e) => {
          pick(e.target.files?.[0], hasProblems);
          e.target.value = "";
        }}
      />

      {dup && (
        <div className="banner warn reveal" style={{ marginTop: 20 }} role="alert">
          <Alert size={20} />
          <div>
            <b>You've already uploaded this list.</b> {dup.message} Nothing new was sent.{" "}
            <Link href={`/run/${dup.runId}`} className="linkbtn">
              Open that run
            </Link>
          </div>
        </div>
      )}
      {fail && (
        <div className="banner warn reveal" style={{ marginTop: 20 }} role="alert">
          <Alert size={20} />
          <div>{fail}</div>
        </div>
      )}

      {!hasProblems && (
        <section className="how" aria-label="How it works">
          <div className="step">
            <div className="no">1</div>
            <b>Upload</b>
            <p>We check the whole file first. If anything is off, you get a plain-English list and can fix it right here. No creator is contacted.</p>
          </div>
          <div className="step">
            <div className="no">2</div>
            <b>We negotiate</b>
            <p>Each creator is offered their standard fee. Anything above your approved cap gets one polite counter, then a no.</p>
          </div>
          <div className="step">
            <div className="no">3</div>
            <b>You hear back once</b>
            <p>Anything outside the brief comes to you as an escalation. When everyone is settled, you get one summary.</p>
          </div>
        </section>
      )}
    </div>
  );
}
