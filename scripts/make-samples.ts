// Generates sample rosters into ./samples. Run: npm run samples
import { mkdirSync, writeFileSync } from "node:fs";
import { buildWorkbook, CREATOR_HEADERS, INVITE_HEADERS, type SheetData } from "../lib/excel/build.ts";

const NAMES: Array<[string, string, string, number, number]> = [
  ["Aanya Kapoor", "skincare", "aanya", 12000, 15000],
  ["Rohan Mehta", "men's grooming", "rohan", 9000, 11000],
  ["Priya Nair", "GRWM", "priya", 15000, 18000],
  ["Sana Qureshi", "beauty reviews", "sana", 8000, 10000],
  ["Karthik Iyer", "wellness", "karthik", 7000, 9000],
  ["Ishita Bose", "dermatology tips", "ishita", 18000, 22000],
  ["Meera Joshi", "Hindi lifestyle", "meera", 6000, 8000],
  ["Arjun Singh", "fitness", "arjun", 10000, 12000],
  ["Tanvi Deshmukh", "Marathi beauty", "tanvi", 5000, 6500],
  ["Farhan Sheikh", "grooming", "farhan", 11000, 13000],
  ["Divya Reddy", "Telugu skincare", "divya", 9500, 12000],
  ["Neha Gupta", "mom-care", "neha", 8500, 10500],
];
const MANAGER = "manager@glowleaf.example";

function clean(): { creators: SheetData; invitations: SheetData } {
  const creators: SheetData = {
    headers: CREATOR_HEADERS,
    rows: NAMES.map(([name, niche, handle, std, max], i) => [`C-${String(i + 1).padStart(3, "0")}`, name, `${handle}@example.com`, niche, std, max]),
  };
  const invitations: SheetData = {
    headers: INVITE_HEADERS,
    rows: NAMES.map((_, i) => [
      `INV-${String(i + 1).padStart(3, "0")}`,
      `C-${String(i + 1).padStart(3, "0")}`,
      "Glow Serum Launch",
      "Vitamin C Serum",
      "1 Reel + 3 Stories",
      `2026-12-${String(15 + (i % 8)).padStart(2, "0")}`,
      MANAGER,
    ]),
  };
  return { creators, invitations };
}

const dir = new URL("../samples/", import.meta.url);
mkdirSync(dir, { recursive: true });
const out = async (name: string, b: Promise<Buffer>) => {
  writeFileSync(new URL(name, dir), await b);
  console.log("wrote samples/" + name);
};

const base = clean();
await out("glowleaf-roster-clean.xlsx", buildWorkbook({ ...base, notes: true }));

const mut = (fn: (d: ReturnType<typeof clean>) => void) => {
  const d = clean();
  fn(d);
  return d;
};
await out("broken-missing-invitations-sheet.xlsx", buildWorkbook({ creators: base.creators, invitations: null }));
await out("broken-unknown-creator.xlsx", buildWorkbook(mut((d) => (d.invitations.rows[3][1] = "C-099"))));
await out("broken-creator-no-email.xlsx", buildWorkbook(mut((d) => (d.creators.rows[2][2] = ""))));
await out("broken-no-manager-email.xlsx", buildWorkbook(mut((d) => (d.invitations.rows[5][6] = ""))));
await out("broken-standard-above-max.xlsx", buildWorkbook(mut((d) => (d.creators.rows[1][4] = 12000))));
await out("broken-duplicate-invite.xlsx", buildWorkbook(mut((d) => (d.invitations.rows[4][0] = "INV-001"))));
await out(
  "broken-many-errors.xlsx",
  buildWorkbook(
    mut((d) => {
      d.creators.rows[2][2] = "";
      d.creators.rows[3][4] = 9000;
      d.creators.rows[3][5] = 8000;
      d.creators.rows[4][4] = "twelve";
      d.invitations.rows[7][1] = "C-099";
      d.invitations.rows[5][6] = "";
    }),
  ),
);
