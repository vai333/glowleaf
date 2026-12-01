"use client";

import { useCallback, useImperativeHandle, useMemo, useRef, useState } from "react";
import type { Draft, DraftRow, DraftTable, TableKey, UploadError } from "@/lib/ui/types";
import { Alert, ArrowRight } from "./Icons";

export type EditorHandle = { focusCell: (table: TableKey, row: number | null, field: string | null) => void };

type Row = { key: string; row: number | null; cells: string[] };
type Tables = Record<TableKey, Row[]>;

const TITLES: Record<TableKey, string> = { creators: "Creators", invitations: "Invitations" };
const HINTS: Record<TableKey, string> = {
  creators: "One row per creator. Fees are whole rupees, like 12000.",
  invitations: "One row per invitation. The Creator column is the Creator ID from the list above.",
};
const OPTIONAL = new Set(["Niche", "Product"]);

let seq = 0;
const nk = () => `r${++seq}`;
const blank = (n: number) => Array.from({ length: n }, () => "");

function seed(t: DraftTable): Row[] {
  const rows = t.rows.map((r) => ({ key: nk(), row: r.row, cells: Array.from({ length: t.headers.length }, (_, i) => r.cells[i] ?? "") }));
  return rows.length || t.found ? rows : [{ key: nk(), row: null, cells: blank(t.headers.length) }];
}

export function FixEditor({
  draft,
  errors,
  busy,
  onSubmit,
  onStartOver,
  editorRef,
}: {
  draft: Draft;
  errors: UploadError[];
  busy: boolean;
  onSubmit: (rows: { creators: DraftRow[]; invitations: DraftRow[] }) => void;
  onStartOver: () => void;
  editorRef: React.Ref<EditorHandle>;
}) {
  const [tables, setTables] = useState<Tables>(() => ({ creators: seed(draft.creators), invitations: seed(draft.invitations) }));
  const wrap = useRef<HTMLDivElement>(null);
  const headers: Record<TableKey, string[]> = { creators: draft.creators.headers, invitations: draft.invitations.headers };

  // error -> cell lookup. Key: table:row:col (col -1 = the whole row)
  const cellErrors = useMemo(() => {
    const m = new Map<string, UploadError[]>();
    const tableErrors: Record<TableKey, UploadError[]> = { creators: [], invitations: [] };
    for (const e of errors) {
      if (!e.table) continue;
      if (e.row == null) {
        tableErrors[e.table].push(e);
        continue;
      }
      const col = e.field ? headers[e.table].indexOf(e.field) : -1;
      const k = `${e.table}:${e.row}:${col}`;
      m.set(k, [...(m.get(k) ?? []), e]);
    }
    return { m, tableErrors };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errors, draft]);

  const focusInput = useCallback((el: HTMLElement | null | undefined) => {
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.focus({ preventScroll: true });
    if (el instanceof HTMLInputElement) el.select();
  }, []);

  useImperativeHandle(
    editorRef,
    () => ({
      focusCell(table, row, field) {
        const root = wrap.current;
        if (!root) return;
        const rows = tables[table];
        const hit = row != null ? rows.find((r) => r.row === row) : undefined;
        const col = field ? Math.max(0, headers[table].indexOf(field)) : 0;
        if (hit) {
          focusInput(root.querySelector<HTMLElement>(`[data-cell="${table}:${hit.key}:${col}"]`));
        } else {
          const head = root.querySelector<HTMLElement>(`[data-table="${table}"]`);
          head?.scrollIntoView({ block: "start", behavior: "smooth" });
          head?.focus({ preventScroll: true });
        }
      },
    }),
    [tables, focusInput], // eslint-disable-line react-hooks/exhaustive-deps
  );

  const setCell = (t: TableKey, key: string, c: number, v: string) =>
    setTables((s) => ({ ...s, [t]: s[t].map((r) => (r.key === key ? { ...r, cells: r.cells.map((x, i) => (i === c ? v : x)) } : r)) }));

  const addRow = (t: TableKey) => {
    const key = nk();
    setTables((s) => ({ ...s, [t]: [...s[t], { key, row: null, cells: blank(headers[t].length) }] }));
    setTimeout(() => focusInput(wrap.current?.querySelector<HTMLElement>(`[data-cell="${t}:${key}:0"]`)), 30);
  };
  const removeRow = (t: TableKey, key: string) => setTables((s) => ({ ...s, [t]: s[t].filter((r) => r.key !== key) }));

  function paste(t: TableKey, key: string, c: number, e: React.ClipboardEvent<HTMLInputElement>) {
    const text = e.clipboardData.getData("text");
    if (!/[\t\n]/.test(text.replace(/\r?\n$/, ""))) return; // single value: let the browser handle it
    e.preventDefault();
    const lines = text.replace(/\r/g, "").replace(/\n$/, "").split("\n").slice(0, 500);
    setTables((s) => {
      const rows = [...s[t]];
      let at = rows.findIndex((r) => r.key === key);
      lines.forEach((line, li) => {
        const vals = line.split("\t");
        let target = rows[at + li];
        if (!target) {
          target = { key: nk(), row: null, cells: blank(headers[t].length) };
          rows.push(target);
        }
        const cells = [...target.cells];
        vals.forEach((v, vi) => {
          if (c + vi < cells.length) cells[c + vi] = v.trim();
        });
        rows[at + li] = { ...target, cells };
      });
      at = -1;
      return { ...s, [t]: rows.slice(0, 500) };
    });
  }

  function onKey(t: TableKey, rIdx: number, c: number, e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const next = tables[t][rIdx + (e.shiftKey ? -1 : 1)];
    if (next) focusInput(wrap.current?.querySelector<HTMLElement>(`[data-cell="${t}:${next.key}:${c}"]`));
    else if (!e.shiftKey) addRow(t);
  }

  function submit() {
    const clean = (rows: Row[]): DraftRow[] =>
      rows.filter((r) => r.row != null || r.cells.some((x) => x.trim())).map((r) => ({ row: r.row, cells: r.cells.map((x) => x.trim()) }));
    onSubmit({ creators: clean(tables.creators), invitations: clean(tables.invitations) });
  }

  return (
    <section className="fixer reveal" aria-label="Fix it here" ref={wrap}>
      <h2 className="title">
        Fix it <span className="accent">here</span>
      </h2>
      <p className="muted" style={{ marginTop: 8, maxWidth: 640 }}>
        Edit the cells below, then press <b>Check and start outreach</b>. Cells with a problem are marked. Nothing is sent until
        every problem is fixed.
      </p>

      {(["creators", "invitations"] as TableKey[]).map((t) => {
        const draftTable = draft[t];
        const rows = tables[t];
        const tErrs = cellErrors.tableErrors[t];
        return (
          <div key={t} className="fx-block">
            <h3 tabIndex={-1} data-table={t}>
              {TITLES[t]} <span className="fx-count">{rows.length}</span>
            </h3>
            <p className="fx-hint">{HINTS[t]}</p>
            {!draftTable.found && (
              <div className="banner warn" role="status">
                <Alert size={18} />
                <div>
                  <b>This list was missing from your file.</b> You can type it in or paste rows straight from a spreadsheet.
                </div>
              </div>
            )}
            {tErrs.map((e, i) => (
              <div key={i} className="banner warn" role="status">
                <Alert size={18} />
                <div>
                  <b>{e.message}</b>
                  {e.fix ? <> {e.fix}</> : null}
                </div>
              </div>
            ))}
            <div className="fx-wrap" role="region" aria-label={`${TITLES[t]} table, scrolls sideways`} tabIndex={0}>
              <table className="fx">
                <thead>
                  <tr>
                    <th className="rn" scope="col">
                      Row
                    </th>
                    {headers[t].map((h) => (
                      <th key={h} scope="col">
                        {h}
                        {OPTIONAL.has(h) ? <span className="opt"> optional</span> : null}
                      </th>
                    ))}
                    <th scope="col" className="act">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, rIdx) => {
                    const rowErrs = r.row != null ? (cellErrors.m.get(`${t}:${r.row}:-1`) ?? []) : [];
                    return (
                      <tr key={r.key} className={rowErrs.length ? "rowbad" : undefined}>
                        <th scope="row" className="rn">
                          {r.row ?? <span className="newtag">new</span>}
                          {rowErrs.length > 0 && <span className="fx-ico" title={rowErrs.map((x) => x.message).join(" ")}><Alert size={13} /></span>}
                        </th>
                        {r.cells.map((val, c) => {
                          const errs = r.row != null ? (cellErrors.m.get(`${t}:${r.row}:${c}`) ?? []) : [];
                          const id = `fx-${t}-${r.key}-${c}`;
                          const msg = errs.map((x) => x.message).join(" ");
                          return (
                            <td key={c} className={errs.length ? "bad" : undefined}>
                              <input
                                className="fx-in"
                                data-cell={`${t}:${r.key}:${c}`}
                                value={val}
                                aria-label={`${headers[t][c]}, row ${r.row ?? "new"}`}
                                aria-invalid={errs.length ? true : undefined}
                                aria-describedby={errs.length ? id : undefined}
                                title={msg || undefined}
                                onChange={(e) => setCell(t, r.key, c, e.target.value)}
                                onPaste={(e) => paste(t, r.key, c, e)}
                                onKeyDown={(e) => onKey(t, rIdx, c, e)}
                                disabled={busy}
                                autoComplete="off"
                                spellCheck={false}
                              />
                              {errs.length > 0 && (
                                <>
                                  <span className="fx-ico" aria-hidden="true">
                                    <Alert size={13} />
                                  </span>
                                  <span className="fx-msg" id={id} role="note">
                                    {msg}
                                  </span>
                                </>
                              )}
                            </td>
                          );
                        })}
                        <td className="act">
                          <button type="button" className="linkbtn" onClick={() => removeRow(t, r.key)} disabled={busy} aria-label={`Remove row ${r.row ?? "new"} from ${TITLES[t]}`}>
                            Remove
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan={headers[t].length + 2} className="fx-empty">
                        No rows yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <button type="button" className="btn small quiet" onClick={() => addRow(t)} disabled={busy} style={{ marginTop: 12 }}>
              + Add a row
            </button>
          </div>
        );
      })}

      <div className="fx-actions">
        <button type="button" className="btn primary" onClick={submit} disabled={busy}>
          {busy ? "Checking…" : "Check and start outreach"} <ArrowRight size={16} />
        </button>
        <button type="button" className="btn quiet" onClick={onStartOver} disabled={busy}>
          Start over
        </button>
        <span className="muted" style={{ fontSize: 13 }}>
          Your edits stay here if something goes wrong.
        </span>
      </div>
    </section>
  );
}
