"use client";

import Image from "next/image";
import Link from "next/link";
import { useState } from "react";
import { MedalIcon, type MedalKind } from "./MedalDefs";
import d from "./District.module.css";

export interface DistrictPlayer {
  slug: string;
  name: string;
  initials: string;
  level: "international" | "national" | "state";
  photo?: string;
  medals: { gold?: number; silver?: number; bronze?: number };
}

const FILTERS = [
  { id: "all", label: "All players" },
  { id: "international", label: "International" },
  { id: "national", label: "National" },
  { id: "state", label: "State" },
] as const;
type Filter = (typeof FILTERS)[number]["id"];
const LEVEL = { international: "International", national: "National", state: "State" } as const;
const KINDS: MedalKind[] = ["gold", "silver", "bronze"];

/**
 * A district's players as small cards (photo, name, medals) with a level
 * filter. International and National players open their own page; State
 * players' cards don't link anywhere.
 */
export function DistrictPlayers({ players, district }: { players: DistrictPlayer[]; district: string }) {
  const [filter, setFilter] = useState<Filter>("all");
  const count = (f: Filter) => (f === "all" ? players.length : players.filter((p) => p.level === f).length);
  const shown = filter === "all" ? players : players.filter((p) => p.level === filter);

  return (
    <div className={d.players}>
      <div className={d.filters} role="group" aria-label="Show players by level">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className={d.filter} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)} disabled={f.id !== "all" && count(f.id) === 0}>
            {f.label}
            <span>{count(f.id)}</span>
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className={d.empty}>{players.length === 0 ? `${district}'s players will be added here soon.` : "No players at this level yet."}</p>
      ) : (
        <ul className={d.grid}>
          {shown.map((p, i) => {
            const body = (
              <>
                <span className={d.photo}>
                  {p.photo ? <Image src={p.photo} alt="" fill sizes="(max-width: 640px) 46vw, 220px" /> : <span className={d.initials}>{p.initials}</span>}
                  <span className={d.badge} data-level={p.level}>
                    {LEVEL[p.level]}
                  </span>
                </span>
                <span className={d.name}>{p.name}</span>
                <span className={d.medals} aria-label="Medals">
                  {KINDS.map((k) => (
                    <span key={k} className={d.medal}>
                      <MedalIcon kind={k} size={16} />
                      <b>{p.medals[k] ?? "–"}</b>
                    </span>
                  ))}
                </span>
              </>
            );
            return (
              <li key={p.slug} style={{ "--i": Math.min(i, 12) } as React.CSSProperties}>
                {p.level === "state" ? (
                  <div className={d.card} data-level={p.level}>
                    {body}
                  </div>
                ) : (
                  <Link href={`/players/${p.slug}`} className={d.card} data-level={p.level}>
                    {body}
                    <span className={d.go} aria-hidden="true">
                      ↗
                    </span>
                  </Link>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
