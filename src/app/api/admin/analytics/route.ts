import { guard, json } from "@/lib/admin/api";
import { analyticsReady, stats } from "@/lib/analytics/store";

export const dynamic = "force-dynamic";

/** Live numbers for the admin's Analytics page. */
export async function GET(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  if (!analyticsReady()) return json(503, { ok: false, message: "Analytics storage is not connected." });
  try {
    return json(200, { ok: true, stats: await stats() });
  } catch (e) {
    console.error("[analytics]", e);
    return json(502, { ok: false, message: "Couldn't read the analytics right now." });
  }
}
