import { notFound } from "next/navigation";
import { listPlayers, readDistricts } from "@/lib/admin/content";
import { attempt, PageHead, SetupNotice } from "@/components/admin/Page";
import { DistrictOrderEditor } from "@/components/admin/DistrictOrderEditor";

export const metadata = { title: "Arrange district players" };

const LEVEL = { international: 0, national: 1, state: 2 } as const;

/** Arrange the order of a district's players on its page. */
export default async function DistrictOrder({ params }: { params: Promise<{ district: string }> }) {
  const { district: slug } = await params;
  const r = await attempt(async () => {
    const [d, players] = await Promise.all([readDistricts(), listPlayers()]);
    const district = d.districts.find((x) => x.slug === slug);
    if (!district) return null;
    const at = new Map((district.order ?? []).map((s, i) => [s, i]));
    const list = players
      .filter((p) => !p.draft && p.district?.trim().toLowerCase() === district.name.toLowerCase())
      .sort((a, b) => (at.get(a.slug) ?? Infinity) - (at.get(b.slug) ?? Infinity) || LEVEL[a.card ?? "state"] - LEVEL[b.card ?? "state"] || a.name.localeCompare(b.name));
    return { district, players: list.map((p) => ({ slug: p.slug, name: p.name, photo: p.photo, card: p.card ?? "state" })) };
  });
  if (r.data === null) notFound();
  return (
    <>
      <PageHead
        kicker="Districts"
        title={r.data ? `${r.data.district.name} players` : "District players"}
        lede="The order the players appear in on the district's page. Players join a district through the District in their profile; new ones are added at the end."
      />
      {r.error && <SetupNotice>{r.error}</SetupNotice>}
      {r.data && <DistrictOrderEditor slug={r.data.district.slug} name={r.data.district.name} initial={r.data.players} />}
    </>
  );
}
