// Payment and content terms, shared by the email cards and the PDF agreement so they can never disagree.

import { formatInr } from "../domain/money.ts";

export type Terms = { paymentDays: number; advancePercent: number; liveDays: number };

const rs = (n: number) => `Rs ${formatInr(n)}`;

/** One short line for the "Payment" row of an email card. */
export function paymentShort(fee: number, t: Terms): string {
  if (t.advancePercent <= 0) return `Within ${t.paymentDays} days of your post going live`;
  if (t.advancePercent >= 100) return `${rs(fee)} up front, on confirmation`;
  return `${t.advancePercent}% on confirmation, the rest within ${t.paymentDays} days of posting`;
}

/** The full wording used in the PDF agreement. */
export function paymentClauses(fee: number, t: Terms, managerEmail: string): string[] {
  const adv = Math.round((fee * Math.min(100, t.advancePercent)) / 100);
  const bal = fee - adv;
  const lines: string[] = [];
  if (t.advancePercent <= 0) {
    lines.push(`The fee is ${rs(fee)} in total, paid in one payment within ${t.paymentDays} days after your post goes live and we receive your invoice.`);
  } else if (t.advancePercent >= 100) {
    lines.push(`The fee is ${rs(fee)} in total, paid in full within 7 days after you confirm this agreement and we receive your invoice.`);
  } else {
    lines.push(`The fee is ${rs(fee)} in total. ${rs(adv)} (${t.advancePercent}%) is paid within 7 days after you confirm this agreement. The balance of ${rs(bal)} is paid within ${t.paymentDays} days after your post goes live.`);
  }
  lines.push(`Please email your invoice, with your bank or UPI details, to ${managerEmail}. All amounts are in Indian Rupees.`);
  lines.push("Taxes are handled as required by Indian law, and any tax deducted at source (TDS) will be shown on the payment advice.");
  return lines;
}
