import { APP_APK_URL } from "@/config/app";
import { analyticsReady, recordDownload } from "@/lib/analytics/store";

export const dynamic = "force-dynamic";

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless/i;

/** /download: counts the download (for the admin's Analytics page), then hands over the APK. */
export async function GET(req: Request) {
  if (analyticsReady() && !BOT.test(req.headers.get("user-agent") ?? ""))
    try {
      await recordDownload();
    } catch (e) {
      console.error("[analytics]", e);
    }
  return new Response(null, { status: 307, headers: { Location: APP_APK_URL, "Cache-Control": "no-store" } });
}
