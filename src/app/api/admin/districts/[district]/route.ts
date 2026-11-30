import { failure, guard, json } from "@/lib/admin/api";
import { saveDistrictOrder } from "@/lib/admin/content";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Publish the order of a district's players (body: { players: [slug, …] }). */
export async function PUT(req: Request, { params }: { params: Promise<{ district: string }> }) {
  const denied = await guard(req);
  if (denied) return denied;
  const { district } = await params;
  try {
    const body = (await req.json()) as { players?: unknown };
    return json(200, { ok: true, ...(await saveDistrictOrder(district, body.players)) });
  } catch (e) {
    return failure(e);
  }
}
