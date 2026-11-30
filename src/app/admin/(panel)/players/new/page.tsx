import { PlayerEditor } from "@/components/admin/PlayerEditor";
import { PageHead } from "@/components/admin/Page";
import { listPlayers, readDistricts } from "@/lib/admin/content";

export const metadata = { title: "New player" };

export default async function NewPlayer({ searchParams }: { searchParams: Promise<{ district?: string }> }) {
  const { district } = await searchParams;
  const [players, d] = await Promise.all([listPlayers().catch(() => []), readDistricts().catch(() => ({ districts: [] }))]);
  const districts = d.districts.map((x) => x.name);
  const preset = districts.find((x) => x.toLowerCase() === district?.trim().toLowerCase());
  return (
    <>
      <PageHead kicker="Players" title="New player" />
      <PlayerEditor isNew initial={preset ? { district: preset } : {}} districts={districts} existing={players.map((p) => ({ slug: p.slug, name: p.name, card: p.card, district: p.district }))} />
    </>
  );
}
