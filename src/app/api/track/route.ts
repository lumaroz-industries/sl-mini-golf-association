import { analyticsReady, record } from "@/lib/analytics/store";
import { sameOrigin } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|pagespeed/i;

/** Anonymous page views and "still here" signals from the website (see lib/analytics/store). */
export async function POST(req: Request) {
  const none = new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  if (!analyticsReady() || !sameOrigin(req) || BOT.test(req.headers.get("user-agent") ?? "")) return none;
  try {
    const body = (await req.json()) as { v?: unknown; p?: unknown; a?: unknown; k?: unknown };
    const visitor = typeof body.v === "string" && /^[a-z0-9-]{8,40}$/i.test(body.v) ? body.v : null;
    const raw = typeof body.p === "string" ? body.p : "";
    const path = raw.startsWith("/") ? raw.split(/[?#]/)[0].slice(0, 120) : null;
    if (!visitor || !path || path.startsWith("/admin")) return none;
    await record({ visitor, path, app: body.a === true, kind: body.k === "ping" ? "ping" : "view" });
  } catch (e) {
    console.error("[analytics]", e);
  }
  return none;
}
