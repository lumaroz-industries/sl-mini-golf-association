import { listOfficials, listPlayers, readDistricts } from "@/lib/admin/content";
import { districtLevel } from "@/content/schema";
import { attempt, PageHead, SetupNotice } from "@/components/admin/Page";
import { DistrictsEditor } from "@/components/admin/DistrictsEditor";

export const metadata = { title: "Districts" };

export default async function DistrictsAdmin() {
  const r = await attempt(async () => {
    const [d, players, officials] = await Promise.all([readDistricts(), listPlayers(), listOfficials()]);
    return d.districts.map((x) => ({
      ...x,
      players: players.filter((p) => !p.draft && p.district?.trim().toLowerCase() === x.name.toLowerCase()).length,
      official: officials.officials.find((o) => o.level === districtLevel(x.slug)),
    }));
  });
  return (
    <>
      <PageHead
        kicker="Players"
        title="Districts"
        lede="Each district gets a button on the Players page and its own page: its main official on top, then its players. A player shows on a district's page when their District is set to it (in their profile)."
      />
      {r.error && <SetupNotice>{r.error}</SetupNotice>}
      {r.data && <DistrictsEditor initial={r.data} />}
    </>
  );
}
