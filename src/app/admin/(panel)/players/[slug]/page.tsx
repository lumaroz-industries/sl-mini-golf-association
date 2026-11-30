import { notFound } from "next/navigation";
import { readDistricts, readPlayer, readTopSeven } from "@/lib/admin/content";
import { PlayerEditor, type PlayerInitial } from "@/components/admin/PlayerEditor";
import { DeleteButton } from "@/components/admin/DeleteButton";
import { attempt, PageHead, SetupNotice } from "@/components/admin/Page";
import Link from "next/link";
import s from "@/components/admin/admin.module.css";

export const metadata = { title: "Edit player" };

export default async function EditPlayer({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ district?: string }> }) {
  const { slug } = await params;
  const { district } = await searchParams;
  const districts = (await readDistricts().catch(() => ({ districts: [] }))).districts.map((x) => x.name);
  const preset = districts.find((x) => x.toLowerCase() === district?.trim().toLowerCase());
  const r = await attempt(() => readPlayer(slug));
  const top = await attempt(() => readTopSeven());
  if (r.error !== undefined) return <SetupNotice>{r.error}</SetupNotice>;
  if (!r.data) notFound();
  const initial = r.data as PlayerInitial;
  const inTop = !!top.data && Object.values(top.data).includes(slug);
  return (
    <>
      <PageHead kicker={inTop ? "Edit player · Top 7" : "Edit player"} title={initial.name ?? slug} />
      <p className={s.help} style={{ margin: "-12px 0 22px" }}>
        {inTop ? "In Maharashtra's Top 7." : "Not in the Top 7 — listed in the player directory."}{" "}
        <Link href="/admin/players/top-7" style={{ color: "var(--gold)", textDecoration: "underline" }}>
          {inTop ? "Change the Top 7" : "Add to the Top 7"}
        </Link>
      </p>
      {preset && (
        <p className={`${s.help} ${s.ok}`} style={{ margin: "-8px 0 18px" }}>
          District set to {preset}. Press Update to show {initial.name ?? "them"} on the {preset} page too (their photo and card stay as they are).
        </p>
      )}
      <PlayerEditor key={slug} isNew={false} initial={{ ...initial, ...(preset ? { district: preset } : {}), slug, draft: initial.draft === true }} districts={districts} />
      {!inTop && (
        <div style={{ marginTop: 40 }}>
          <DeleteButton collection="players" slug={slug} title={initial.name ?? slug} after="/admin/players" />
        </div>
      )}
    </>
  );
}
