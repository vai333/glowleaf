import { NextResponse, type NextRequest } from "next/server";

/**
 * Optional password gate for the dashboard. Set APP_PASSWORD to turn it on (username: anything).
 * /api/tick (bearer secret) is excluded below.
 */
export function proxy(req: NextRequest) {
  const pass = process.env.APP_PASSWORD;
  if (!pass) return NextResponse.next();
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    try {
      const given = atob(header.slice(6)).split(":").slice(1).join(":");
      if (given === pass) return NextResponse.next();
    } catch {}
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Glowleaf"' },
  });
}

export const config = {
  matcher: ["/((?!api/tick|_next/static|_next/image|favicon.ico).*)"],
};
