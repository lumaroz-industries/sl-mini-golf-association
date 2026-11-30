import { failure, guard, json } from "@/lib/admin/api";
import { saveDistricts } from "@/lib/admin/content";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Publish the district list (body: { districts: [{ slug?, name }, …] } in order). */
export async function PUT(req: Request) {
  const denied = await guard(req);
  if (denied) return denied;
  try {
    const body = (await req.json()) as { districts?: unknown };
    return json(200, { ok: true, ...(await saveDistricts(body.districts)) });
  } catch (e) {
    return failure(e);
  }
}
