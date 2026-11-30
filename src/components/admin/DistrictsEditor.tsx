"use client";

import Link from "next/link";
import { useState } from "react";
import { api } from "./client";
import s from "./admin.module.css";

type Row = { slug: string; name: string; official: string; players: number; own?: { id: string; name: string; role: string } };
type OfficialOption = { id: string; name: string; role: string };

const slugOf = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Add, rename, reorder and remove districts; links to each one's official and players. */
export function DistrictsEditor({ initial, officials }: { initial: Row[]; officials: OfficialOption[] }) {
  const [rows, setRows] = useState(initial);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const key = (list: Row[]) => JSON.stringify(list.map((r) => [r.slug, r.name, r.official]));
  const changed = key(rows) !== key(initial);

  const add = () => {
    const n = name.trim().replace(/\s+/g, " ");
    if (!n) return;
    const slug = slugOf(n);
    if (!slug || rows.some((r) => r.slug === slug)) return setMsg({ ok: false, text: `${n} is already in the list.` });
    setRows([...rows, { slug, name: n, official: "", players: 0 }]);
    setName("");
    setMsg(undefined);
  };
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= rows.length) return;
    const next = [...rows];
    [next[i], next[j]] = [next[j], next[i]];
    setRows(next);
  };
  const save = async () => {
    setBusy(true);
    setMsg(undefined);
    const r = await api("PUT", "/api/admin/districts", { districts: rows.map(({ slug, name, official }) => ({ slug, name, official })) });
    setBusy(false);
    setMsg(r.ok ? { ok: true, text: "Published. The website updates in a minute or two." } : { ok: false, text: String(r.message ?? "Couldn't save.") });
  };

  return (
    <div className={s.form} style={{ gap: 18 }}>
      {rows.length === 0 && <div className={s.empty}>No districts yet. Add the first one below.</div>}
      <ul className={s.list}>
        {rows.map((r, i) => (
          <li key={r.slug} className={s.row} style={{ alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 260px", minWidth: 0 }}>
              <input className={s.input} value={r.name} aria-label="District name" onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, name: e.target.value } : x)))} />
              <p className={s.help} style={{ marginTop: 6 }}>
                Page: /players/districts/{r.slug} · {r.players} player{r.players === 1 ? "" : "s"}
                {initial.some((x) => x.slug === r.slug) ? "" : " · new, publish to create its page"}
              </p>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <select
                className={s.input}
                style={{ width: "auto", minWidth: 220 }}
                aria-label={`Main official of ${r.name}`}
                value={r.official}
                onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, official: e.target.value } : x)))}
              >
                <option value="">{r.own ? `Main official: ${r.own.name}` : "Main official: none yet"}</option>
                {officials.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name} · {o.role}
                  </option>
                ))}
              </select>
              {!r.official && !r.own && (
                <Link className={`${s.btn} ${s.small}`} href={`/admin/officials/new?level=district-${r.slug}`}>
                  + New official
                </Link>
              )}
              {initial.some((x) => x.slug === r.slug) && (
                <Link className={`${s.btn} ${s.small}`} href={`/admin/players/districts/${r.slug}`}>
                  ⇅ Arrange players
                </Link>
              )}
              <Link className={`${s.btn} ${s.small}`} href={`/admin/players/new?district=${encodeURIComponent(r.name)}`}>
                + Add player
              </Link>
              <button type="button" className={`${s.btn} ${s.small}`} onClick={() => move(i, -1)} disabled={i === 0} aria-label={`Move ${r.name} up`}>
                ↑
              </button>
              <button type="button" className={`${s.btn} ${s.small}`} onClick={() => move(i, 1)} disabled={i === rows.length - 1} aria-label={`Move ${r.name} down`}>
                ↓
              </button>
              <button
                type="button"
                className={`${s.btn} ${s.small} ${s.danger}`}
                onClick={() => confirm(`Remove ${r.name}? Its button and page go; its players and official stay (just not grouped).`) && setRows(rows.filter((_, k) => k !== i))}
              >
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
        <label className={s.field} style={{ flex: "1 1 240px" }}>
          <span className={s.label}>New district</span>
          <input className={s.input} value={name} placeholder="e.g. Nagpur" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), add())} />
        </label>
        <button type="button" className={s.btn} onClick={add}>
          + Add district
        </button>
      </div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
        <button type="button" className={`${s.btn} ${s.primary}`} disabled={busy || !changed} onClick={save}>
          {busy ? "Publishing…" : "Publish"}
        </button>
        {msg && <p className={`${s.help} ${msg.ok ? s.ok : s.err}`}>{msg.text}</p>}
      </div>
      <p className={s.help}>
        Renaming a district: also update the District of its players (in their profiles) so they stay on its page. The main official: pick someone already on the Officials page (their card and photo are reused, and they stay on the Officials page), or add a new official just for the district.
      </p>
    </div>
  );
}
