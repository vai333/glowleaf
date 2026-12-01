import { writeFileSync } from "node:fs";
import { buildContractPdf } from "../lib/pdf/contract.ts";
const base = { inviteCode: "INV-001", creatorName: "Riya Kapoor", creatorEmail: "riya.kapoor@example.com", campaign: "Glow Serum Launch", product: "Glow Serum Launch", deliverable: "1 Reel and 2 Stories", postDeadline: "2026-12-15", fee: 10000, managerEmail: "manager@glowleaf.example", terms: { paymentDays: 15, advancePercent: 0, liveDays: 30 } };
writeFileSync("assets/_offer.pdf", await buildContractPdf({ ...base, kind: "OFFER" }));
writeFileSync("assets/_confirmed.pdf", await buildContractPdf({ ...base, kind: "CONFIRMED", fee: 12000, terms: { paymentDays: 20, advancePercent: 30, liveDays: 45 } }));
console.log("ok");
