"use client";

import { useEffect, useState } from "react";
import type { Stats } from "@/lib/analytics/store";
import { api } from "./client";
import a from "./analytics.module.css";

type Range = "day" | "week" | "month";
const RANGES: Array<{ id: Range; label: string }> = [
  { id: "day", label: "Last 24 hours" },
  { id: "week", label: "Last 7 days" },
  { id: "month", label: "Last 30 days" },
];

const fmt = (n: number) => n.toLocaleString("en-IN");
const PAGE_NAMES: Record<string, string> = { "/": "Home", "/players": "Players", "/officials": "Officials", "/articles": "Articles", "/updates": "Updates", "/gallery": "Gallery", "/social-media": "Social Media", "/contact": "Contact" };
const pageName = (p: string) => PAGE_NAMES[p] ?? p;

/** The Analytics page's numbers, refreshed every 15 seconds. */
export function AnalyticsBoard({ initial }: { initial: Stats }) {
  const [s, setS] = useState(initial);
  const [range, setRange] = useState<Range>("week");
  const [stale, setStale] = useState(false);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      if (document.visibilityState !== "visible") return;
      const r = await api("GET", "/api/admin/analytics");
      if (!alive) return;
      if (r.ok) (setS(r.stats as Stats), setStale(false));
      else setStale(true);
    };
    const t = window.setInterval(load, 15_000);
    document.addEventListener("visibilitychange", load);
    return () => ((alive = false), window.clearInterval(t), document.removeEventListener("visibilitychange", load));
  }, []);

  const days = range === "day" ? s.daily.slice(-1) : range === "week" ? s.daily.slice(-7) : s.daily;
  const max = Math.max(1, ...s.daily.map((d) => d.visitors));
  const shown = range === "day" ? s.daily.slice(-7) : days;

  return (
    <div className={a.board}>
      <section className={`${a.card} ${a.live}`} aria-live="polite">
        <span className={a.dot} aria-hidden="true" />
        <div>
          <p className={a.label}>Live now</p>
          <p className={a.big}>{fmt(s.live)}</p>
          <p className={a.sub}>
            {s.live === 1 ? "person" : "people"} on the website in the last 2 minutes{s.liveApp ? ` · ${fmt(s.liveApp)} in the app` : ""}
          </p>
        </div>
      </section>

      <section className={`${a.card} ${a.app}`}>
        <p className={a.label}>Android app</p>
        <p className={a.big}>{fmt(Math.max(s.app.users, s.app.downloads))}</p>
        <p className={a.sub}>people with the app</p>
        <dl className={a.split}>
          <div>
            <dt>Opened the app</dt>
            <dd>{fmt(s.app.users)}</dd>
          </div>
          <div>
            <dt>APK downloads · all time</dt>
            <dd>{fmt(s.app.downloads)}</dd>
          </div>
        </dl>
        <p className={a.note}>
          Downloads are every download of the APK since the first release (counted by GitHub){s.app.button ? `; ${fmt(s.app.button)} of them from the website's buttons since analytics began` : ""}. People who already had the app are counted under “Opened the app” the first time they open it after analytics began.
        </p>
      </section>

      <section className={`${a.card} ${a.visits}`}>
        <div className={a.tabs} role="tablist" aria-label="Period">
          {RANGES.map((r) => (
            <button key={r.id} type="button" role="tab" aria-selected={range === r.id} className={a.tab} onClick={() => setRange(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
        <div className={a.pair}>
          <div>
            <p className={a.label}>Visitors</p>
            <p className={a.big}>{fmt(s.visitors[range])}</p>
            <p className={a.sub}>different people</p>
          </div>
          <div>
            <p className={a.label}>Page views</p>
            <p className={a.big}>{fmt(s.views[range])}</p>
            <p className={a.sub}>pages opened</p>
          </div>
        </div>
        <div className={a.chart} aria-label="Visitors per day">
          {shown.map((d) => (
            <div key={d.day} className={a.barWrap} title={`${d.day}: ${d.visitors} visitors, ${d.views} page views`}>
              <span className={a.bar} style={{ height: `${Math.max(2, (d.visitors / max) * 100)}%` }} />
              {shown.length <= 7 && <span className={a.barLabel}>{new Date(d.day).toLocaleDateString("en-IN", { weekday: "short" })}</span>}
            </div>
          ))}
        </div>
      </section>

      <section className={`${a.card} ${a.pages}`}>
        <p className={a.label}>Most visited pages · last 7 days</p>
        {s.pages.length === 0 ? (
          <p className={a.sub}>No visits recorded yet.</p>
        ) : (
          <ol className={a.list}>
            {s.pages.map((p) => (
              <li key={p.path}>
                <span>{pageName(p.path)}</span>
                <b>{fmt(p.views)}</b>
              </li>
            ))}
          </ol>
        )}
      </section>

      <p className={a.foot}>
        Updated {new Date(s.at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        {stale ? " · couldn't refresh, retrying" : ""}. Counts are anonymous: no names or IP addresses are stored.
      </p>
      <p className={a.foot}>
        Visits are counted here from 30 November 2026. Visits before that are in Vercel Web Analytics:{" "}
        <a href="https://vercel.com/dashboard" target="_blank" rel="noopener noreferrer" style={{ color: "#e3c27a", textDecoration: "underline" }}>
          Vercel → the project → Analytics
        </a>
        .
      </p>
    </div>
  );
}
