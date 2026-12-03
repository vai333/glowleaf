// Plain-language explanations for every validation problem: what is wrong, why GlowLeaf needs it
// fixed, and exactly what to do. Written for a busy brand manager, not an engineer.

import type { VError } from "./validate.ts";

export type Explained = VError & { where: string; why: string; fix: string };

const WHY_BLANK: Record<string, [string, string]> = {
  "Email": ["We have no email address for this creator, so GlowLeaf has no way to contact them.", "Type the creator's email address."],
  "Creator ID": ["Without an ID, GlowLeaf can't tell which creator this row is.", "Type a short unique ID, like C-001."],
  "Name": ["GlowLeaf greets each creator by name in the email.", "Type the creator's name."],
  "Standard Fee": ["GlowLeaf opens every offer with this fee, so it can't make an offer without it.", "Type the usual fee in rupees, digits only, like 12000."],
  "Max Approved Fee": ["This is the highest fee you've approved. GlowLeaf never goes above it, so it must know the number.", "Type the highest approved fee in rupees, digits only, like 15000."],
  "Invite ID": ["Every email subject starts with the invite ID, so each invitation needs one.", "Type a unique ID, like INV-001."],
  "Creator": ["This invitation doesn't say which creator is being invited.", "Type the Creator ID (or name) from the Creators list."],
  "Campaign": ["The email tells the creator which campaign this is.", "Type the campaign name."],
  "Product": ["The email names the product the creator will promote.", "Type the product name, or leave the whole column out and the campaign name is used."],
  "Deliverable": ["The email tells the creator what to make, like '1 Reel and 2 Stories'.", "Type what the creator should deliver."],
  "Posting Deadline": ["The email tells the creator when to post.", "Type the posting date, like 2026-12-15."],
};

export function explain(e: VError): Explained {
  const listName = e.table === "creators" ? "Creators" : e.table === "invitations" ? "Invitations" : e.sheet;
  const where = listName ? `${listName} list${e.row ? `, row ${e.row}` : ""}${e.field ? `, "${e.field}"` : ""}` : "The whole file";
  let why = "GlowLeaf can't safely use this part of the file.";
  let fix = "Correct it and check again.";
  const f = e.field ?? "";
  switch (e.code) {
    case "E01":
      why = "GlowLeaf reads Excel, Apple Numbers or Google Sheets files, and this is a different kind of file.";
      fix = "Save your list as Excel (.xlsx) or Numbers, or paste a Google Sheets link instead.";
      break;
    case "E02":
      why = "The file is bigger than GlowLeaf accepts (8 MB). A creator list is normally tiny, so this is probably the wrong file.";
      fix = "Check you picked the right file, or remove images and extra tabs and try again.";
      break;
    case "E03":
      why = "GlowLeaf couldn't open the file. It may be empty, damaged, or locked with a password.";
      fix = "Open it on your computer to check it works, remove any password, save it again, then upload it.";
      break;
    case "E04":
      why = "Files with macros (.xlsm) can run hidden programs, so GlowLeaf doesn't accept them.";
      fix = "Save a copy as a normal Excel (.xlsx) workbook without macros.";
      break;
    case "E05":
      why = `GlowLeaf needs two lists in your file: one for the creators and one for the invitations. The ${e.sheet ?? "required"} list wasn't found.`;
      fix = "Use the editor below to add it, or rename the tab to \"Creators\" or \"Invitations\" and upload again.";
      break;
    case "E06":
      why = `A column that GlowLeaf needs${f ? ` ("${f}")` : ""} is missing, so it can't read that information.`;
      fix = `Fill in the "${f || "missing"}" column in the editor below, or add that column to your file.`;
      break;
    case "E07":
      why = "The list has a heading row but no people in it, so there is nobody to contact.";
      fix = "Add the creators or invitations in the editor below.";
      break;
    case "E08": {
      const [w, x] = WHY_BLANK[f] ?? ["This cell is empty, but GlowLeaf needs it.", "Type the missing value."];
      why = w;
      fix = x;
      break;
    }
    case "E09":
      why = "Fees must be plain rupee amounts so GlowLeaf can compare them with the creator's ask. Words or odd symbols can't be compared safely.";
      fix = "Type digits only, like 12000. (₹, commas and 12k are fine too.)";
      break;
    case "E10":
      why = "A fee of zero or less can't be offered to a creator.";
      fix = "Type the real fee as a positive number, like 12000.";
      break;
    case "E11":
      why = "The highest approved fee is lower than the usual fee. GlowLeaf treats the highest fee as a hard limit it never goes above, so the two numbers don't make sense together.";
      fix = "Make the Max Approved Fee equal to or higher than the Standard Fee (or fix whichever one is typed wrong).";
      break;
    case "E12":
      why = "This doesn't look like a real email address, so the email would bounce.";
      fix = "Check it for typos. It should look like name@company.com.";
      break;
    case "E13":
      why = "Two creators have the same ID, so GlowLeaf couldn't tell them apart.";
      fix = "Give each creator their own unique ID.";
      break;
    case "E14":
      why = "Two invitations have the same invite ID. Replies are matched by this ID, so they could get mixed up.";
      fix = "Give each invitation its own unique ID, like INV-001, INV-002.";
      break;
    case "E15":
      why = "This invitation points to a creator who isn't on your Creators list, so GlowLeaf doesn't know who to email or what fee limit applies.";
      fix = "Correct the creator on this row, or add that creator to the Creators list.";
      break;
    case "E16":
      why = "The same creator is invited twice, so they would get two emails about one campaign and their replies would be confused.";
      fix = "Keep one invitation for this creator and delete the other.";
      break;
    case "E17":
      why = "Two creators share one email address, so their replies would land in the same inbox and could be mixed up.";
      fix = "Give each creator their own email address, or remove the duplicate.";
      break;
    case "E18":
      why = "This cell holds a formula, and GlowLeaf only reads typed values (a formula's result can change without warning).";
      fix = "Copy the cell and paste it back as a value, or just type the value.";
      break;
    case "E20":
      why = "The brand manager receives the escalations and the final summary. Without a valid address, nobody would hear back.";
      fix = "Type the brand manager's email address, like name@company.com.";
      break;
    case "E22":
      why = "The list is longer than GlowLeaf handles in one go (500 rows).";
      fix = "Split it into two files and upload them one after the other.";
      break;
    case "E23":
      why = "Some of these creators are already being contacted in another run. Emailing them again would confuse them.";
      fix = "Wait for the other run to finish, or remove those creators from this list.";
      break;
    case "E24":
      why = "GlowLeaf couldn't open that Google Sheets link. Usually the sheet is private, so Google refuses to share it.";
      fix = "In Google Sheets, press Share, set General access to \"Anyone with the link\" (Viewer), and paste the link again.";
      break;
    case "E25":
      why = "Every email subject starts with the invite ID in square brackets, like [INV-001], and replies are matched by it. IDs with spaces, slashes, dots, accents or other symbols can't be used safely.";
      fix = "Rename it like INV-001: the letters INV, a dash, then letters or digits only.";
      break;
    case "E99":
      why = "Something went wrong on our side while saving, so GlowLeaf stopped before sending anything.";
      fix = "Try again in a moment. Nobody was emailed.";
      break;
  }
  return { ...e, where, why, fix };
}

export const explainAll = (errors: VError[]): Explained[] => errors.map(explain);
