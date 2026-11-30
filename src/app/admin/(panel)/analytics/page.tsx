import { analyticsReady, stats } from "@/lib/analytics/store";
import { attempt, PageHead, SetupNotice } from "@/components/admin/Page";
import { AnalyticsBoard } from "@/components/admin/AnalyticsBoard";

export const metadata = { title: "Analytics" };

export default async function AnalyticsPage() {
  const ready = analyticsReady();
  const first = ready ? await attempt(stats) : undefined;
  return (
    <>
      <PageHead kicker="Website" title="Analytics" lede="Who's on the website right now, visits over the last day, week and month, and the Android app. Updates by itself every 15 seconds." />
      {!ready && (
        <SetupNotice>
          <b>Analytics storage is not connected.</b> In Vercel → Storage, connect the Upstash (Redis) database to this project, then redeploy.
        </SetupNotice>
      )}
      {first?.error && <SetupNotice>{first.error}</SetupNotice>}
      {ready && first?.data && <AnalyticsBoard initial={first.data} />}
    </>
  );
}
