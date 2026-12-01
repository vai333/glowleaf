import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as XLSX from "xlsx";
import { convertUploaded, googleSheetId } from "./convert.ts";
import { validateWorkbook } from "./validate.ts";

const sample = () => readFileSync(new URL("../../samples/official-sample.xlsx", import.meta.url));

test(".xls is converted and validates identically to .xlsx", async () => {
  const wb = XLSX.read(sample(), { cellDates: true });
  const xls = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "biff8" }));
  const c = convertUploaded(xls, "roster.xls");
  assert.ok(c.ok);
  if (c.ok) {
    const v = await validateWorkbook(c.buffer, c.fileName);
    assert.ok(v.ok, JSON.stringify(v));
    if (v.ok) assert.equal(v.data.creators[0].standardFee, 10000);
  }
});

test(".numbers sample converts and validates", async () => {
  let buf: Buffer;
  try {
    buf = readFileSync(new URL("../../samples/official-sample.numbers", import.meta.url));
  } catch {
    return; // sample not present
  }
  const c = convertUploaded(buf, "roster.numbers");
  assert.ok(c.ok);
  if (c.ok) assert.ok((await validateWorkbook(c.buffer, c.fileName)).ok);
});

test("unsupported and broken files give clear errors, never throw", () => {
  for (const [name, code] of [["x.csv", "E01"], ["x.pdf", "E01"], ["x", "E01"], ["x.xlsm", "E04"], ["x.xlsx", "E03"], ["x.xls", "E03"], ["x.numbers", "E03"]] as const) {
    const c = convertUploaded(Buffer.from("garbage not a spreadsheet"), name);
    assert.ok(!c.ok, name);
    if (!c.ok) assert.equal(c.errors[0].code, code, name);
  }
});

test("only real docs.google.com sheet links are accepted (no SSRF)", () => {
  const id = "1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789";
  assert.equal(googleSheetId(`https://docs.google.com/spreadsheets/d/${id}/edit?usp=sharing`), id);
  assert.equal(googleSheetId(`https://docs.google.com/spreadsheets/d/e/${id}/pubhtml`), id);
  for (const bad of ["http://docs.google.com/spreadsheets/d/" + id, `https://evil.com/spreadsheets/d/${id}`, "https://docs.google.com.evil.com/spreadsheets/d/" + id, "https://docs.google.com/document/d/" + id, "http://169.254.169.254/", "not a url", ""]) {
    assert.equal(googleSheetId(bad), null, bad);
  }
});

test("native Numbers file with both tables on ONE sheet converts and validates", async () => {
  let buf: Buffer;
  try {
    buf = readFileSync(new URL("../../samples/official-sample-two-tables.numbers", import.meta.url));
  } catch {
    return;
  }
  const c = convertUploaded(buf, "natural.numbers");
  assert.ok(c.ok);
  if (c.ok) {
    const v = await validateWorkbook(c.buffer, c.fileName);
    assert.ok(v.ok, JSON.stringify(v));
    if (v.ok) assert.equal(v.data.creators[0].maxFee, 14000);
  }
});
