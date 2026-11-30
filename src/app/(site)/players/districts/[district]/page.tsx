import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDistrict, getDistrictOfficials, getDistrictPlayers, getDistrictsContent, getOfficialsPageContent, getSocialPageContent, sameDistrict } from "@/content/repository";
import { deriveHandle } from "@/config/social-platforms";
import { AssociationCard } from "@/components/social/AssociationCard";
import assoc from "@/components/social/AssociationCard.module.css";
import { OfficialCard } from "@/components/officials/OfficialCard";
import { MedalDefs } from "@/components/players/MedalDefs";
import { DistrictPlayers, type DistrictPlayer } from "@/components/players/DistrictPlayers";
import { initialsOf, medalTotals } from "@/lib/players";
import d from "@/components/players/District.module.css";

export async function generateStaticParams() {
  return (await getDistrictsContent()).districts.map((x) => ({ district: x.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ district: string }> }): Promise<Metadata> {
  const district = await getDistrict((await params).district);
  if (!district) return {};
  return {
    title: `${district.name} players`,
    description: `Mini golf players from ${district.name} district, Maharashtra, and the official who leads the game there.`,
    alternates: { canonical: `/players/districts/${district.slug}` },
  };
}

/** A district's page: its main official, then all its players (small cards, filtered by level). */
export default async function DistrictPage({ params }: { params: Promise<{ district: string }> }) {
  const district = await getDistrict((await params).district);
  if (!district) notFound();
  const [officials, players, officialsPage, social] = await Promise.all([getDistrictOfficials(district.slug), getDistrictPlayers(district), getOfficialsPageContent(), getSocialPageContent()]);
  // The district's association, from the Social Media page (matched by its place).
  const association = social.accounts.find((a) => a.type === "organisation" && sameDistrict(a.label, district.name));
  const cards: DistrictPlayer[] = players.map((p) => ({
    slug: p.slug,
    name: p.name,
    initials: initialsOf(p.name),
    level: p.card ?? "state",
    photo: (p.card === "international" ? (p.intlPhoto ?? p.photo) : p.photo)?.src,
    medals: medalTotals(p),
  }));
  const levelName = `${district.name} District`;

  return (
    <div className={d.page}>
      <div className={d.glow} aria-hidden="true" />
      <header className={`container ${d.header}`}>
        <Link href="/players#districts" className={d.back}>
          ← All districts
        </Link>
        <span className={d.kicker}>District · Maharashtra</span>
        <h1 className={d.title}>{district.name}</h1>
        <p className={d.intro}>Mini golf in {district.name}: the official who leads the game here, and every player from the district.</p>
      </header>

      <div className={`container ${d.official}`}>
        {officials.length > 0 ? (
          officials.map((o) => <OfficialCard key={o.id} official={o} revealLabel={officialsPage.revealLabel} levelName={levelName} />)
        ) : (
          <OfficialCard revealLabel={officialsPage.revealLabel} role="District official" levelName={levelName} />
        )}
        {association && (
          <div className={assoc.single}>
            <AssociationCard name={association.name ?? `${district.name} Association`} place={district.name} url={association.url} handle={association.handle ?? deriveHandle(association.platform, association.url)} />
          </div>
        )}
      </div>

      <section className="container" aria-labelledby="district-players">
        <h2 id="district-players" className={d.sub}>
          Players from {district.name}
        </h2>
        <MedalDefs />
        <DistrictPlayers players={cards} district={district.name} />
      </section>
    </div>
  );
}
