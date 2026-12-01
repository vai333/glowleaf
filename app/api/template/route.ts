import { buildWorkbook, TEMPLATE_CREATORS, TEMPLATE_INVITES } from "@/lib/excel/build";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const buf = await buildWorkbook({ creators: TEMPLATE_CREATORS, invitations: TEMPLATE_INVITES, notes: true });
  return new Response(new Uint8Array(buf), {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": 'attachment; filename="glowleaf-roster-template.xlsx"',
    },
  });
}
