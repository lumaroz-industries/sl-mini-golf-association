import "server-only";
import { githubConfig } from "@/lib/admin/storage";

/**
 * Website analytics, kept in a small Redis database (Upstash, connected to the
 * Vercel project: KV_REST_API_URL and KV_REST_API_TOKEN). Only anonymous
 * counts: a random visitor id made in the browser, the page path, and whether
 * the visit came from the Android app. No names, no IP addresses.
 *
 *   live            sorted set: visitor id → last time seen (the last 2 minutes = "live")
 *   uv:h:<hour>     unique visitors per hour (HyperLogLog, kept 2 days)
 *   uv:d:<day>      unique visitors per day (HyperLogLog, kept 40 days)
 *   pv:h / pv:d     page views per hour / day
 *   pages:d:<day>   page views per page path, per day
 *   app             everyone who has opened the Android app (HyperLogLog, forever)
 *   live:app        app visitors seen recently (set, expires 10 minutes after the last one)
 *   downloads       APK downloads through /download (counter, forever); the page shows
 *                   GitHub's all-time count for the APK, which also covers older downloads
 */

const url = () => process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL ?? "";
const token = () => process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? "";
const P = process.env.ANALYTICS_PREFIX ?? "sl:a:";
const LIVE_MS = 2 * 60 * 1000;
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;

export const analyticsReady = () => !!(url() && token());

type Cmd = Array<string | number>;
async function redis(cmds: Cmd[]): Promise<unknown[]> {
  const res = await fetch(`${url()}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token()}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmds),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Analytics storage answered ${res.status}.`);
  const out = (await res.json()) as Array<{ result?: unknown; error?: string }>;
  return out.map((x) => x.result);
}

const pad = (n: number) => String(n).padStart(2, "0");
const dayKey = (t: number) => {
  const d = new Date(t);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
};
const hourKey = (t: number) => `${dayKey(t)}${pad(new Date(t).getUTCHours())}`;

/** A page view ("view") or a still-here signal every ~45 s ("ping"). */
export async function record(hit: { visitor: string; path: string; app: boolean; kind: "view" | "ping" }) {
  const now = Date.now();
  const h = hourKey(now);
  const d = dayKey(now);
  const cmds: Cmd[] = [
    ["ZADD", `${P}live`, now, hit.visitor],
    ["ZREMRANGEBYSCORE", `${P}live`, 0, now - LIVE_MS],
  ];
  if (hit.app) cmds.push(["PFADD", `${P}app`, hit.visitor], ["SADD", `${P}live:app`, hit.visitor], ["EXPIRE", `${P}live:app`, 600]);
  if (hit.kind === "view") {
    cmds.push(
      ["PFADD", `${P}uv:h:${h}`, hit.visitor],
      ["EXPIRE", `${P}uv:h:${h}`, 2 * 86400],
      ["PFADD", `${P}uv:d:${d}`, hit.visitor],
      ["EXPIRE", `${P}uv:d:${d}`, 40 * 86400],
      ["INCR", `${P}pv:h:${h}`],
      ["EXPIRE", `${P}pv:h:${h}`, 2 * 86400],
      ["INCR", `${P}pv:d:${d}`],
      ["EXPIRE", `${P}pv:d:${d}`, 40 * 86400],
      ["HINCRBY", `${P}pages:d:${d}`, hit.path, 1],
      ["EXPIRE", `${P}pages:d:${d}`, 40 * 86400],
    );
  }
  await redis(cmds);
}

export async function recordDownload() {
  await redis([["INCR", `${P}downloads`]]);
}

/**
 * All-time APK downloads, as counted by GitHub for every release of the
 * website app (every way of downloading it, since the very first release).
 * Null when GitHub can't be reached.
 */
async function githubDownloads(): Promise<number | null> {
  const { token, repo, api } = githubConfig();
  if (!repo) return null;
  try {
    const res = await fetch(`${api}/repos/${repo}/releases?per_page=100`, {
      headers: { Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      next: { revalidate: 300 },
    });
    if (!res.ok) return null;
    const releases = (await res.json()) as Array<{ assets?: Array<{ name: string; download_count: number }> }>;
    let n = 0;
    for (const r of releases) for (const a of r.assets ?? []) if (a.name === "SL-Mini-Golf.apk") n += a.download_count;
    return n;
  } catch {
    return null;
  }
}

export interface Stats {
  live: number;
  liveApp: number;
  visitors: { day: number; week: number; month: number };
  views: { day: number; week: number; month: number };
  /** users: opened the app (since analytics began); downloads: all-time (GitHub), button: via the website's buttons since analytics began. */
  app: { users: number; downloads: number; button: number };
  daily: Array<{ day: string; visitors: number; views: number }>;
  pages: Array<{ path: string; views: number }>;
  at: number;
}

export async function stats(): Promise<Stats> {
  const now = Date.now();
  const hours = Array.from({ length: 24 }, (_, i) => hourKey(now - i * HOUR));
  const days = Array.from({ length: 30 }, (_, i) => dayKey(now - i * DAY)); // today first
  const cmds: Cmd[] = [
    ["ZCOUNT", `${P}live`, now - LIVE_MS, "+inf"],
    ["PFCOUNT", ...hours.map((k) => `${P}uv:h:${k}`)],
    ["PFCOUNT", ...days.slice(0, 7).map((k) => `${P}uv:d:${k}`)],
    ["PFCOUNT", ...days.map((k) => `${P}uv:d:${k}`)],
    ["MGET", ...hours.map((k) => `${P}pv:h:${k}`)],
    ["MGET", ...days.map((k) => `${P}pv:d:${k}`)],
    ["PFCOUNT", `${P}app`],
    ["GET", `${P}downloads`],
    ["ZRANGEBYSCORE", `${P}live`, now - LIVE_MS, "+inf"],
    ...days.map((k): Cmd => ["PFCOUNT", `${P}uv:d:${k}`]),
    ...days.slice(0, 7).map((k): Cmd => ["HGETALL", `${P}pages:d:${k}`]),
  ];
  const [r, gh] = await Promise.all([redis(cmds), githubDownloads()]);
  const num = (v: unknown) => Number(v ?? 0) || 0;
  const sum = (v: unknown) => (Array.isArray(v) ? v.reduce((a: number, x) => a + num(x), 0) : 0);
  const dayViews = (r[5] as unknown[]) ?? [];

  // Who of the live visitors is in the app: check them against the app set.
  const liveIds = (r[8] as string[]) ?? [];
  let liveApp = 0;
  if (liveIds.length) {
    // A HyperLogLog can't be asked "is X in it", so app visitors are also kept in
    // a short-lived set (live:app, cleared 10 minutes after the last app visit).
    const res = await redis([["SMISMEMBER", `${P}live:app`, ...liveIds]]);
    liveApp = ((res[0] as number[]) ?? []).filter(Boolean).length;
  }

  const pageTotals = new Map<string, number>();
  for (const h of r.slice(9 + days.length)) {
    const arr = (h as string[]) ?? [];
    for (let i = 0; i + 1 < arr.length; i += 2) pageTotals.set(arr[i], (pageTotals.get(arr[i]) ?? 0) + num(arr[i + 1]));
  }

  return {
    live: num(r[0]),
    liveApp,
    visitors: { day: num(r[1]), week: num(r[2]), month: num(r[3]) },
    views: { day: sum(r[4]), week: sum(dayViews.slice(0, 7)), month: sum(dayViews) },
    app: { users: num(r[6]), downloads: gh ?? num(r[7]), button: num(r[7]) },
    daily: days
      .map((k, i) => ({ day: `${k.slice(0, 4)}-${k.slice(4, 6)}-${k.slice(6, 8)}`, visitors: num(r[9 + i]), views: num(dayViews[i]) }))
      .reverse(),
    pages: [...pageTotals.entries()]
      .map(([path, views]) => ({ path, views }))
      .sort((a, b) => b.views - a.views)
      .slice(0, 10),
    at: now,
  };
}
