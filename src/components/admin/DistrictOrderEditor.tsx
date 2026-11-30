"use client";

import Link from "next/link";
import { useState } from "react";
import { api, waitUntilLive } from "./client";
import s from "./admin.module.css";
import t from "./international.module.css";

type P = { slug: string; name: string; photo?: string; card: "state" | "national" | "international" };
const LEVEL = { international: "International", national: "National", state: "State" } as const;
const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** Drag a card or use the arrows to set the order of a district's players, then publish. */
export function DistrictOrderEditor({ slug, name, initial }: { slug: string; name: string; initial: P[] }) {
  const [list, setList] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [drag, setDrag] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "ok" | "err" | "info"; text: React.ReactNode }>();
  const changed = list.some((p, i) => saved[i]?.slug !== p.slug);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= list.length || from === to) return;
    const next = [...list];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setList(next);
    setMsg(undefined);
  };

  async function publish() {
    setBusy(true);
    setMsg({ tone: "info", text: "Publishing…" });
    const r = await api("PUT", `/api/admin/districts/${slug}`, { players: list.map((p) => p.slug) });
    setBusy(false);
    if (!r.ok) return setMsg({ tone: "err", text: r.message ?? "Could not save the order." });
    setSaved(list);
    const commit = r.commit as string;
    const view = (
      <a href={`/players/districts/${slug}`} target="_blank" rel="noreferrer">
        View it ↗
      </a>
    );
    if (commit === "local") return setMsg({ tone: "ok", text: <>Published (local preview). {view}</> });
    setMsg({ tone: "info", text: "Published! The website is updating — this usually takes 1–2 minutes…" });
    const live = await waitUntilLive(commit, (sec) => setMsg({ tone: "info", text: `Published! The website is updating… (${sec}s)` }));
    setMsg({ tone: "ok", text: live ? <>The {name} order is live. {view}</> : <>Published. The website should update within a few minutes. {view}</> });
  }

  return (
    <div className={s.form}>
      <section className={t.block}>
        <header className={t.head}>
          <h2 className={t.title}>
            {name} players <span className={t.count}>{list.length}</span>
          </h2>
          <p className={s.help}>Drag a card or use the arrows to change the order. This is the order on the {name} page (the level filters keep it too).</p>
        </header>
        {list.length === 0 ? (
          <div className={s.empty}>
            No players in {name} yet. Set a player&apos;s District to {name} in their profile, or{" "}
            <Link href={`/admin/players/new?district=${encodeURIComponent(name)}`} style={{ color: "var(--gold)", textDecoration: "underline" }}>
              add a new player
            </Link>
            .
          </div>
        ) : (
          <ol className={t.grid}>
            {list.map((p, i) => (
              <li
                key={p.slug}
                className={t.tile}
                draggable
                data-dragging={drag === p.slug || undefined}
                data-changed={saved[i]?.slug !== p.slug || undefined}
                onDragStart={(e) => (setDrag(p.slug), e.dataTransfer.setData("text/plain", p.slug), (e.dataTransfer.effectAllowed = "move"))}
                onDragEnd={() => setDrag(undefined)}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (drag && drag !== p.slug) move(list.findIndex((x) => x.slug === drag), i);
                }}
                onDrop={(e) => e.preventDefault()}
              >
                <span className={t.num}>{i + 1}</span>
                <div className={t.photo}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {p.photo ? <img src={p.photo} alt="" draggable={false} /> : <span>{initials(p.name)}</span>}
                </div>
                <b className={t.name}>{p.name}</b>
                <span className={t.tags}>
                  <span className={s.pill}>{LEVEL[p.card]}</span>
                </span>
                <span className={t.actions}>
                  <button type="button" className={`${s.btn} ${s.small}`} onClick={() => move(i, i - 1)} disabled={i === 0} aria-label={`Move ${p.name} earlier`}>
                    ←
                  </button>
                  <button type="button" className={`${s.btn} ${s.small}`} onClick={() => move(i, i + 1)} disabled={i === list.length - 1} aria-label={`Move ${p.name} later`}>
                    →
                  </button>
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        <button type="button" className={`${s.btn} ${s.primary}`} disabled={busy || !changed} onClick={publish}>
          {busy ? "Publishing…" : `Publish ${name} order`}
        </button>
        {changed && (
          <button type="button" className={s.btn} disabled={busy} onClick={() => (setList(saved), setMsg(undefined))}>
            Undo changes
          </button>
        )}
        {msg && <span className={`${s.help} ${msg.tone === "err" ? s.err : msg.tone === "ok" ? s.ok : ""}`}>{msg.text}</span>}
      </div>
    </div>
  );
}
