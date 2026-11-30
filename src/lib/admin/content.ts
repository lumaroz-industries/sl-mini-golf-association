import "server-only";
import { parse as parseYaml, stringify as stringifyYaml } from "yaml";
import { z } from "zod";
import sharp from "sharp";
import { ArticleFrontmatter, DistrictsContent, districtLevel, GalleryAlbumFile, GalleryManifest, Official, OfficialsPageContent, Player, PlayersPageContent, playerSections, UpdateFrontmatter, type PlayerSection } from "@/content/schema";
import playersPage from "@/content/sources/local/players.json";
import articleCategories from "@/content/sources/local/article-categories.json";
import galleryCategories from "@/content/sources/local/gallery-categories.json";
import people from "@/content/sources/local/people.json";
import { getStorage, type Change } from "./storage";
import { nameFrom } from "./shared";
import { isProtected } from "@/config/protected-content";
import { createHash } from "node:crypto";

/**
 * What the admin edits, written in exactly the same files and formats as
 * the hand-written content (see the templates and README). Everything is
 * checked with the site's own schemas before it is saved, so a publish can
 * never break the website build.
 */

const CONTENT = "src/content/sources/local";
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Never used as a web address: the two templates, and "new" (the admin's "create" page). */
const TEMPLATES = new Set(["update-template", "article-template", "new"]);
const BLOB_ID = /^[0-9a-f]{40}$/;

export class ContentError extends Error {
  constructor(
    message: string,
    public issues?: string[],
  ) {
    super(message);
  }
}

export type Collection = "updates" | "articles";

/* ------------------------------------------------------------------ helpers */

function splitFrontmatter(text: string): { data: Record<string, unknown>; body: string } {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { data: {}, body: text };
  return { data: (parseYaml(m[1]) ?? {}) as Record<string, unknown>, body: m[2].replace(/^\r?\n/, "") };
}

function toMarkdown(data: Record<string, unknown>, body: string): string {
  return `---\n${stringifyYaml(data, { lineWidth: 0 })}---\n\n${body.trim()}\n`;
}

/** Drop empty strings, empty objects and undefined, recursively. */
function clean<T>(v: T): T {
  if (Array.isArray(v)) return v.map(clean).filter((x) => x !== undefined && x !== "") as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) {
      const c = clean(x);
      if (c === undefined || c === "" || c === null) continue;
      if (typeof c === "object" && !Array.isArray(c) && Object.keys(c as object).length === 0) continue;
      out[k] = c;
    }
    return out as T;
  }
  if (typeof v === "string") return v.trim() as T;
  return v;
}

function issuesOf(error: z.ZodError): string[] {
  return error.issues.map((i) => `${i.path.join(" → ") || "details"}: ${i.message}`);
}

const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10); // India date

/* ------------------------------------------------------- updates & articles */

export interface ListItem {
  slug: string;
  title: string;
  date: string;
  draft: boolean;
  label?: string;
  pinned?: boolean;
  invalid?: boolean;
}

export async function listEntries(collection: Collection): Promise<ListItem[]> {
  const storage = getStorage();
  const files = (await storage.list(`${CONTENT}/${collection}`)).filter((f) => /\/[a-z0-9-]+\.md$/.test(f));
  const items = await Promise.all(
    files.map(async (f): Promise<ListItem | null> => {
      const slug = f.split("/").pop()!.replace(/\.md$/, "");
      if (TEMPLATES.has(slug)) return null;
      const text = await storage.readText(f);
      if (text === null) return null;
      const { data } = splitFrontmatter(text);
      const schema = collection === "updates" ? UpdateFrontmatter : ArticleFrontmatter;
      const ok = schema.safeParse(data).success;
      return {
        slug,
        title: String(data.title ?? slug),
        date: String(data.publishedAt ?? ""),
        draft: data.draft === true,
        label: String(collection === "updates" ? (data.type ?? "") : (data.category ?? "")),
        pinned: data.pinned === true,
        invalid: !ok,
      };
    }),
  );
  return items.filter((x): x is ListItem => !!x).sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

export async function readEntry(collection: Collection, slug: string): Promise<{ data: Record<string, unknown>; body: string } | null> {
  if (!SLUG.test(slug) || TEMPLATES.has(slug)) return null;
  const text = await getStorage().readText(`${CONTENT}/${collection}/${slug}.md`);
  return text === null ? null : splitFrontmatter(text);
}

export interface Upload {
  /** Repository path, e.g. public/updates/<slug>/photo-ab12.webp */
  path: string;
  blob: string;
}

export interface SaveEntryInput {
  mode: "create" | "edit";
  data: Record<string, unknown>;
  body: string;
  uploads?: Upload[];
}

export async function saveEntry(collection: Collection, input: SaveEntryInput): Promise<{ slug: string; commit: string; draft: boolean }> {
  const storage = getStorage();
  const data = clean({ ...input.data });
  const slug = String(data.slug ?? "");
  if (!SLUG.test(slug) || TEMPLATES.has(slug)) throw new ContentError("Choose a web address using lowercase letters, numbers and hyphens, e.g. pune-open-2026.");
  const file = `${CONTENT}/${collection}/${slug}.md`;
  const existing = await storage.readText(file);
  if (input.mode === "create" && existing !== null) throw new ContentError(`There is already ${collection === "updates" ? "an update" : "an article"} at this web address (${slug}). Choose another.`);
  if (input.mode === "edit" && existing === null) throw new ContentError("This item no longer exists — it may have been deleted.");

  const body = String(input.body ?? "").replace(/\r\n/g, "\n");
  if (!body.trim()) throw new ContentError("Write the text before publishing.");

  const schema = collection === "updates" ? UpdateFrontmatter : ArticleFrontmatter;
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ContentError("Some details need fixing.", issuesOf(parsed.error));

  // Cross-checks the website build also makes.
  if (collection === "articles") {
    const a = parsed.data as z.infer<typeof ArticleFrontmatter>;
    if (!articleCategories.some((c) => c.id === a.category)) throw new ContentError(`Unknown category "${a.category}".`);
    if ("personId" in a.author && !people.some((p) => p.id === (a.author as { personId: string }).personId)) throw new ContentError("Unknown author.");
  } else {
    const u = parsed.data as z.infer<typeof UpdateFrontmatter>;
    if (u.article) {
      const art = await readEntry("articles", u.article);
      if (!art) throw new ContentError(`The linked article "${u.article}" does not exist.`);
      if (art.data.draft === true && data.draft !== true) throw new ContentError("The linked article is still a draft — publish it first, or remove the link.");
    }
  }

  // Images: keep the ones the text or details still use, add new uploads, delete the rest.
  const folder = `public/${collection}/${slug}`;
  const text = toMarkdown(data, body);
  const used = (p: string) => text.includes("/" + p.replace(/^public\//, ""));
  const changes: Change[] = [{ path: file, text }];
  for (const u of input.uploads ?? []) {
    if (!u.path.startsWith(`${folder}/`) || !/^[a-z0-9-]+\.webp$/.test(u.path.slice(folder.length + 1)) || !BLOB_ID.test(u.blob)) throw new ContentError("An uploaded image is invalid — please upload it again.");
    if (used(u.path)) changes.push({ path: u.path, blob: u.blob });
  }
  const uploaded = new Set((input.uploads ?? []).map((u) => u.path));
  for (const old of await storage.list(folder)) if (!used(old) && !uploaded.has(old)) changes.push({ path: old, delete: true });

  const title = String(data.title);
  const draft = data.draft === true;
  const what = collection === "updates" ? "update" : "article";
  const verb = draft ? "Save draft" : input.mode === "create" ? "Publish" : "Edit";
  const commit = await storage.commit(`Admin: ${verb} ${what} "${title}"`, changes);
  return { slug, commit, draft };
}

export async function deleteEntry(collection: Collection, slug: string): Promise<string> {
  if (!SLUG.test(slug) || TEMPLATES.has(slug)) throw new ContentError("Not found.");
  if (isProtected(collection, slug)) throw new ContentError("This article is protected and can't be deleted from the admin.");
  const storage = getStorage();
  const entry = await readEntry(collection, slug);
  if (!entry) throw new ContentError("This item no longer exists.");
  if (collection === "articles") {
    // Updates that link to this article would break the build.
    for (const u of await listEntries("updates")) {
      const e = await readEntry("updates", u.slug);
      if (e?.data.article === slug) throw new ContentError(`The update "${u.title}" links to this article. Remove the link there first.`);
    }
  }
  const changes: Change[] = [{ path: `${CONTENT}/${collection}/${slug}.md`, delete: true }, ...(await storage.list(`public/${collection}/${slug}`)).map((p) => ({ path: p, delete: true as const }))];
  return storage.commit(`Admin: Delete ${collection === "updates" ? "update" : "article"} "${String(entry.data.title ?? slug)}"`, changes);
}

/* ------------------------------------------------------------------- images */

const MAX_UPLOAD = 4 * 1024 * 1024;

/** A photo for an update or article: one 1600px-wide WebP, no metadata. */
export async function processImage(collection: Collection | "players" | "officials", slug: string, original: string, data: Buffer) {
  if (!SLUG.test(slug)) throw new ContentError("Set the web address (slug) before adding photos.");
  if (data.length > MAX_UPLOAD) throw new ContentError("This photo is too large.");
  const img = sharp(data, { failOn: "none" }).rotate();
  const { data: out, info } = await img.resize({ width: 1600, withoutEnlargement: true }).webp({ quality: 82 }).toBuffer({ resolveWithObject: true });
  const name = `${nameFrom(original)}-${Math.random().toString(36).slice(2, 6)}.webp`;
  const blob = await getStorage().putBinary(out);
  return { path: `public/${collection}/${slug}/${name}`, src: `/${collection}/${slug}/${name}`, blob, width: info.width, height: info.height };
}

/* ------------------------------------------------------------------ gallery */

const GALLERY_WIDTHS = [480, 960, 1600, 2400];

export interface AlbumListItem {
  slug: string;
  title: string;
  date: string;
  draft: boolean;
  count: number;
  cover?: string;
}

export async function listAlbums(): Promise<AlbumListItem[]> {
  const storage = getStorage();
  const files = (await storage.list(`${CONTENT}/gallery`)).filter((f) => f.endsWith("/album.yaml"));
  const out = await Promise.all(
    files.map(async (f): Promise<AlbumListItem | null> => {
      const slug = f.split("/").slice(-2)[0];
      const a = await readAlbum(slug);
      if (!a) return null;
      const coverFile = a.album.cover || a.album.photos[0]?.file;
      const m = coverFile ? a.manifest[coverFile] : undefined;
      return { slug, title: a.album.title, date: a.album.date, draft: a.album.draft, count: a.album.photos.length, cover: m ? `/gallery/${slug}/${m.id}-${m.widths[0]}.webp` : undefined };
    }),
  );
  return out.filter((x): x is AlbumListItem => !!x).sort((a, b) => b.date.localeCompare(a.date));
}

export async function readAlbum(slug: string) {
  if (!SLUG.test(slug)) return null;
  const storage = getStorage();
  const yaml = await storage.readText(`${CONTENT}/gallery/${slug}/album.yaml`);
  if (yaml === null) return null;
  const raw = (parseYaml(yaml) ?? {}) as Record<string, unknown>;
  const album = GalleryAlbumFile.safeParse(raw);
  const manifestText = await storage.readText(`${CONTENT}/gallery/${slug}/photos.json`);
  const manifest = manifestText ? GalleryManifest.safeParse(JSON.parse(manifestText)) : null;
  return {
    album: album.success
      ? album.data
      : { title: String(raw.title ?? slug), date: String(raw.date ?? today()), draft: raw.draft === true, photos: [], city: undefined, description: undefined, cover: undefined },
    manifest: manifest?.success ? manifest.data : {},
  };
}

export type ManifestEntry = GalleryManifest[string];

/** One gallery photo: the same sizes, placeholder and metadata stripping as `npm run gallery`. */
export async function processGalleryPhoto(album: string, file: string, data: Buffer) {
  if (!SLUG.test(album)) throw new ContentError("Set the album's web address before adding photos.");
  if (data.length > MAX_UPLOAD) throw new ContentError("This photo is too large.");
  const id = nameFrom(file);
  const { data: oriented, info } = await sharp(data, { failOn: "none" }).rotate().toBuffer({ resolveWithObject: true });
  const max = Math.min(info.width, GALLERY_WIDTHS[GALLERY_WIDTHS.length - 1]);
  const widths = [...new Set([...GALLERY_WIDTHS.filter((w) => w < max), max])];
  const storage = getStorage();
  const blobs: Upload[] = [];
  for (const w of widths) {
    const out = await sharp(oriented).resize({ width: w }).webp({ quality: 80 }).toBuffer();
    blobs.push({ path: `public/gallery/${album}/${id}-${w}.webp`, blob: await storage.putBinary(out) });
  }
  const blur = await sharp(oriented).resize({ width: 24 }).webp({ quality: 40 }).toBuffer();
  const entry: ManifestEntry = {
    id,
    width: max,
    height: Math.round((info.height * max) / info.width),
    widths,
    blur: `data:image/webp;base64,${blur.toString("base64")}`,
    hash: createHash("sha1").update(data).digest("hex").slice(0, 16),
  };
  return { file, entry, blobs };
}

export interface SaveAlbumInput {
  mode: "create" | "edit";
  slug: string;
  album: { title: string; date: string; category?: string; city?: string; description?: string; cover?: string; draft: boolean; photos: Array<{ file: string; alt: string; caption?: string }> };
  newPhotos?: Record<string, { entry: ManifestEntry; blobs: Upload[] }>;
}

export async function saveAlbum(input: SaveAlbumInput): Promise<{ slug: string; commit: string; draft: boolean }> {
  const storage = getStorage();
  const slug = input.slug;
  if (!SLUG.test(slug)) throw new ContentError("Choose a web address using lowercase letters, numbers and hyphens, e.g. pune-open-2026.");
  if (slug === "new") throw new ContentError("Choose another web address.");
  const current = await readAlbum(slug);
  if (input.mode === "create" && current) throw new ContentError(`There is already an album at this web address (${slug}). Choose another.`);
  if (input.mode === "edit" && !current) throw new ContentError("This album no longer exists — it may have been deleted.");

  const album = clean({ ...input.album, draft: input.album.draft === true });
  if (!album.photos?.length) throw new ContentError("Add at least one photo.");
  const parsed = GalleryAlbumFile.safeParse(album);
  if (!parsed.success) throw new ContentError("Some details need fixing.", issuesOf(parsed.error));
  if (album.cover && !album.photos.some((p) => p.file === album.cover)) delete album.cover;
  if (album.category && !galleryCategories.some((c) => c.id === album.category)) throw new ContentError(`Unknown category "${album.category}".`);

  // Photo sizes: from new uploads or the existing manifest.
  const manifest: GalleryManifest = {};
  const changes: Change[] = [];
  const staged = new Map<string, string>(); // repo path → blob id
  const ids = new Set<string>();
  for (const p of album.photos) {
    const fresh = input.newPhotos?.[p.file];
    const entry = fresh?.entry ?? current?.manifest[p.file];
    if (!entry) throw new ContentError(`The photo "${p.file}" did not finish uploading — please add it again.`);
    if (!SLUG.test(entry.id) || ids.has(entry.id)) throw new ContentError(`Two photos have the same name (${entry.id}). Remove one and add it again.`);
    ids.add(entry.id);
    manifest[p.file] = GalleryManifest.parse({ [p.file]: entry })[p.file];
    if (fresh) {
      for (const b of fresh.blobs) {
        if (!b.path.startsWith(`public/gallery/${slug}/${entry.id}-`) || !BLOB_ID.test(b.blob)) throw new ContentError("An uploaded photo is invalid — please add it again.");
        staged.set(b.path, b.blob);
        changes.push({ path: b.path, blob: b.blob });
      }
    }
  }

  // Link-preview collage: cover first, then the next three.
  const order = [...album.photos].sort((a, b) => (a.file === album.cover ? -1 : b.file === album.cover ? 1 : 0)).slice(0, 4);
  const W = 1200,
    H = 630;
  const tiles =
    order.length === 1
      ? [{ x: 0, y: 0, w: W, h: H }]
      : order.length === 2
        ? [{ x: 0, y: 0, w: 600, h: H }, { x: 600, y: 0, w: 600, h: H }]
        : order.length === 3
          ? [{ x: 0, y: 0, w: 700, h: H }, { x: 700, y: 0, w: 500, h: 315 }, { x: 700, y: 315, w: 500, h: 315 }]
          : [{ x: 0, y: 0, w: 700, h: H }, { x: 700, y: 0, w: 500, h: 315 }, { x: 700, y: 315, w: 250, h: 315 }, { x: 950, y: 315, w: 250, h: 315 }];
  const layers = await Promise.all(
    order.map(async (p, i) => {
      const m = manifest[p.file];
      const w = m.widths.find((x) => x >= 960) ?? m.widths[m.widths.length - 1];
      const path = `public/gallery/${slug}/${m.id}-${w}.webp`;
      const src = staged.has(path) ? await storage.readStaged(staged.get(path)!) : await storage.readBinary(path);
      if (!src) throw new ContentError("Could not build the link preview — please try again.");
      const t = tiles[i];
      return { input: await sharp(src).resize(t.w - 4, t.h - 4, { fit: "cover" }).toBuffer(), left: t.x + 2, top: t.y + 2 };
    }),
  );
  const og = await sharp({ create: { width: W, height: H, channels: 3, background: "#050807" } }).composite(layers).jpeg({ quality: 82 }).toBuffer();
  changes.push({ path: `public/gallery/${slug}/og.jpg`, blob: await storage.putBinary(og) });

  // Remove files of photos that were taken out.
  const keep = new Set([`public/gallery/${slug}/og.jpg`, ...Object.values(manifest).flatMap((m) => m.widths.map((w) => `public/gallery/${slug}/${m.id}-${w}.webp`))]);
  for (const old of await storage.list(`public/gallery/${slug}`)) if (!keep.has(old)) changes.push({ path: old, delete: true });

  const yaml = `# Album details — managed in the admin (/admin/gallery). Photos are listed in display order.\n${stringifyYaml(album, { lineWidth: 0 })}`;
  changes.push({ path: `${CONTENT}/gallery/${slug}/album.yaml`, text: yaml });
  changes.push({ path: `${CONTENT}/gallery/${slug}/photos.json`, text: JSON.stringify(manifest, null, 2) + "\n" });

  const draft = album.draft === true;
  const verb = draft ? "Save draft" : input.mode === "create" ? "Publish" : "Edit";
  const commit = await storage.commit(`Admin: ${verb} album "${album.title}"`, changes);
  return { slug, commit, draft };
}

export async function deleteAlbum(slug: string): Promise<string> {
  const storage = getStorage();
  const a = await readAlbum(slug);
  if (!a) throw new ContentError("This album no longer exists.");
  const files = [...(await storage.list(`${CONTENT}/gallery/${slug}`)), ...(await storage.list(`public/gallery/${slug}`))];
  return storage.commit(`Admin: Delete album "${a.album.title}"`, files.map((p) => ({ path: p, delete: true as const })));
}

export { today };

/* ------------------------------------------------------------------ players */

export interface PlayerListItem {
  slug: string;
  name: string;
  district?: string;
  gender?: "female" | "male";
  draft: boolean;
  results: number;
  photo?: string;
  topSeven: boolean;
  international: boolean;
  /** Which level sections (International, National, State) the player is in. */
  sections: PlayerSection[];
  card?: "state" | "national" | "international";
}

/* ------------------------------------------------------------------ top 7 */

const PLAYERS_PAGE = `${CONTENT}/players.json`;

/** The seven places, in screen order: three on the left (outer → inner), the centre, three on the right (inner → outer). */
export const TOP_SEVEN_SLOTS = ["left-3", "left-2", "left-1", "center", "right-1", "right-2", "right-3"] as const;
export type TopSevenSlot = (typeof TOP_SEVEN_SLOTS)[number];
export type TopSevenLineup = Record<TopSevenSlot, string | null>;

type Featured = { slug: string; side: "left" | "center" | "right"; place?: number };

async function readPlayersPage(): Promise<Record<string, unknown> & { featured: Featured[] }> {
  const text = await getStorage().readText(PLAYERS_PAGE);
  if (!text) throw new ContentError("The players page settings are missing.");
  return JSON.parse(text);
}

/** Featured entries → the seven places (players without a place fill the free ones nearest the centre, as on the website). */
function toLineup(featured: Featured[]): TopSevenLineup {
  const lineup = Object.fromEntries(TOP_SEVEN_SLOTS.map((k) => [k, null])) as TopSevenLineup;
  for (const side of ["left", "right"] as const) {
    const own = featured.filter((f) => f.side === side);
    const places: Array<string | null> = [null, null, null];
    for (const f of own) if (f.place) places[f.place - 1] = f.slug;
    for (const f of own) if (!f.place) { const i = places.indexOf(null); if (i !== -1) places[i] = f.slug; }
    places.forEach((slug, i) => (lineup[`${side}-${i + 1}` as TopSevenSlot] = slug));
  }
  lineup.center = featured.find((f) => f.side === "center")?.slug ?? null;
  return lineup;
}

export async function readTopSeven(): Promise<TopSevenLineup> {
  return toLineup((await readPlayersPage()).featured ?? []);
}

async function topSevenSlugs(): Promise<Set<string>> {
  try {
    return new Set((await readPlayersPage()).featured.map((f) => f.slug));
  } catch {
    return new Set((playersPage.featured as Array<{ slug: string }>).map((f) => f.slug));
  }
}

/** Saves the line-up chosen in the admin: only existing, published players, each once. */
export async function saveTopSeven(lineup: Partial<Record<string, unknown>>): Promise<{ commit: string }> {
  const storage = getStorage();
  const seen = new Set<string>();
  const featured: Featured[] = [];
  for (const key of TOP_SEVEN_SLOTS) {
    const v = lineup[key];
    if (v === null || v === undefined || v === "") continue;
    const slug = String(v);
    if (!SLUG.test(slug)) throw new ContentError("One of the places has an invalid player.");
    if (seen.has(slug)) throw new ContentError("A player can only be in one place in the Top 7.");
    seen.add(slug);
    const p = await readPlayer(slug);
    if (!p) throw new ContentError(`The player "${slug}" no longer exists.`);
    if (p.draft === true) throw new ContentError(`${String(p.name ?? slug)} is still a draft — publish them first, then add them to the Top 7.`);
    if (key === "center") featured.push({ slug, side: "center" });
    else {
      const [side, place] = key.split("-") as ["left" | "right", string];
      featured.push({ slug, side, place: Number(place) });
    }
  }
  const page = await readPlayersPage();
  const next = { ...page, featured };
  const parsed = PlayersPageContent.safeParse(next);
  if (!parsed.success) throw new ContentError("The line-up needs fixing.", issuesOf(parsed.error));
  const commit = await storage.commit("Admin: Update Maharashtra's Top 7", [{ path: PLAYERS_PAGE, text: JSON.stringify(next, null, 2) + "\n" }]);
  return { commit };
}

/* ------------------------------------------- level sections (International, National) */

type LevelSection = { players?: string[] } & Record<string, unknown>;
export const SECTION_LABELS: Record<PlayerSection, string> = { international: "International", national: "National" };

export function isPlayerSection(v: unknown): v is PlayerSection {
  return typeof v === "string" && (playerSections as readonly string[]).includes(v);
}

/** A level section's players, in order. */
export async function readSection(section: PlayerSection): Promise<string[]> {
  const page = await readPlayersPage();
  return ((page[section] as LevelSection | undefined)?.players ?? []).filter((s) => typeof s === "string");
}

export const readInternational = () => readSection("international");

async function sectionMembers(): Promise<Record<PlayerSection, Set<string>>> {
  let page: Record<string, unknown>;
  try {
    page = await readPlayersPage();
  } catch {
    page = playersPage as Record<string, unknown>;
  }
  return Object.fromEntries(playerSections.map((s) => [s, new Set(((page[s] as LevelSection | undefined)?.players ?? []) as string[])])) as Record<PlayerSection, Set<string>>;
}

/** Saves a level section chosen in the admin: existing, published players, each once, in order. */
export async function saveSection(sectionName: PlayerSection, list: unknown): Promise<{ commit: string }> {
  const label = SECTION_LABELS[sectionName];
  if (!Array.isArray(list)) throw new ContentError("The list of players is missing.");
  const players: string[] = [];
  for (const v of list) {
    const slug = String(v);
    if (!SLUG.test(slug)) throw new ContentError("One of the players is invalid.");
    if (players.includes(slug)) throw new ContentError(`A player can only be in the ${label} section once.`);
    const p = await readPlayer(slug);
    if (!p) throw new ContentError(`The player "${slug}" no longer exists.`);
    if (p.draft === true) throw new ContentError(`${String(p.name ?? slug)} is still a draft — publish them first, then add them here.`);
    players.push(slug);
  }
  const page = await readPlayersPage();
  const current = PlayersPageContent.safeParse(page);
  const section = current.success ? current.data[sectionName] : ((page[sectionName] as LevelSection | undefined) ?? {});
  const next = { ...page, [sectionName]: { ...section, players } };
  const parsed = PlayersPageContent.safeParse(next);
  if (!parsed.success) throw new ContentError("The list needs fixing.", issuesOf(parsed.error));
  const commit = await getStorage().commit(`Admin: Update the ${label} players`, [{ path: PLAYERS_PAGE, text: JSON.stringify(next, null, 2) + "\n" }]);
  return { commit };
}

export async function listPlayers(): Promise<PlayerListItem[]> {
  const storage = getStorage();
  const files = (await storage.list(`${CONTENT}/players`)).filter((f) => f.endsWith(".json"));
  const [top, members] = await Promise.all([topSevenSlugs(), sectionMembers()]);
  const items = await Promise.all(
    files.map(async (f): Promise<PlayerListItem | null> => {
      const text = await storage.readText(f);
      if (!text) return null;
      const d = JSON.parse(text) as Record<string, unknown>;
      const slug = f.split("/").pop()!.replace(/\.json$/, "");
      return {
        slug,
        name: String(d.name ?? slug),
        district: d.district ? String(d.district) : undefined,
        gender: d.gender === "female" || d.gender === "male" ? d.gender : undefined,
        draft: d.draft === true,
        results: Array.isArray(d.results) ? d.results.length : 0,
        photo: (d.photo as { src?: string } | undefined)?.src,
        topSeven: top.has(slug),
        international: members.international.has(slug),
        sections: playerSections.filter((s) => members[s].has(slug)),
        card: d.card === "national" || d.card === "international" || d.card === "state" ? d.card : undefined,
      };
    }),
  );
  return items.filter((x): x is PlayerListItem => !!x).sort((a, b) => a.name.localeCompare(b.name));
}

export async function readPlayer(slug: string): Promise<Record<string, unknown> | null> {
  if (!SLUG.test(slug) || slug === "new") return null;
  const text = await getStorage().readText(`${CONTENT}/players/${slug}.json`);
  return text ? (JSON.parse(text) as Record<string, unknown>) : null;
}

export async function savePlayer(input: { mode: "create" | "edit"; data: Record<string, unknown>; uploads?: Upload[] }): Promise<{ slug: string; commit: string; draft: boolean }> {
  const storage = getStorage();
  const data = clean({ ...input.data });
  const slug = String(data.slug ?? "");
  if (!SLUG.test(slug) || slug === "new" || slug === "top-7" || slug === "districts" || (playerSections as readonly string[]).includes(slug)) throw new ContentError("Choose a web address using lowercase letters, numbers and hyphens, e.g. first-last.");
  const file = `${CONTENT}/players/${slug}.json`;
  const existing = await storage.readText(file);
  if (input.mode === "create" && existing !== null) throw new ContentError(`There is already a player at this web address (${slug}). Choose another.`);
  if (input.mode === "edit" && existing === null) throw new ContentError("This player no longer exists — they may have been deleted.");
  const parsed = Player.safeParse(data);
  if (!parsed.success) throw new ContentError("Some details need fixing.", issuesOf(parsed.error));

  const text = JSON.stringify(data, null, 2) + "\n";
  const folder = `public/players/${slug}`;
  const used = (p: string) => text.includes("/" + p.replace(/^public\//, ""));
  const changes: Change[] = [{ path: file, text }];
  for (const u of input.uploads ?? []) {
    if (!u.path.startsWith(`${folder}/`) || !/^[a-z0-9-]+\.webp$/.test(u.path.slice(folder.length + 1)) || !BLOB_ID.test(u.blob)) throw new ContentError("An uploaded photo is invalid — please upload it again.");
    if (used(u.path)) changes.push({ path: u.path, blob: u.blob });
  }
  const uploaded = new Set((input.uploads ?? []).map((u) => u.path));
  for (const old of await storage.list(folder)) if (!used(old) && !uploaded.has(old)) changes.push({ path: old, delete: true });

  const draft = data.draft === true;
  // A published National or International player shows in that section on the
  // Players page too: add them at the end if they aren't in it yet.
  const card = data.card === "national" || data.card === "international" ? data.card : undefined;
  if (card && !draft) {
    const page = await readPlayersPage();
    const sec = page[card] as LevelSection | undefined;
    if (sec && !(sec.players ?? []).includes(slug)) changes.push({ path: PLAYERS_PAGE, text: JSON.stringify({ ...page, [card]: { ...sec, players: [...(sec.players ?? []), slug] } }, null, 2) + "\n" });
  }
  const commit = await storage.commit(`Admin: ${draft ? "Save draft" : input.mode === "create" ? "Add" : "Edit"} player "${String(data.name)}"`, changes);
  return { slug, commit, draft };
}

export async function deletePlayer(slug: string): Promise<string> {
  const p = await readPlayer(slug);
  if (!p) throw new ContentError("This player no longer exists.");
  if ((await topSevenSlugs()).has(slug)) throw new ContentError("This player is in Maharashtra's Top 7. Take them out of the line-up first (Players → Top 7).");
  const storage = getStorage();
  const changes: Change[] = [{ path: `${CONTENT}/players/${slug}.json`, delete: true }, ...(await storage.list(`public/players/${slug}`)).map((x) => ({ path: x, delete: true as const }))];
  // Take them out of the level sections (International, National, State) too.
  const page = await readPlayersPage();
  let next: Record<string, unknown> = page;
  for (const sec of playerSections) {
    const s = next[sec] as LevelSection | undefined;
    if (s?.players?.includes(slug)) next = { ...next, [sec]: { ...s, players: s.players.filter((x) => x !== slug) } };
  }
  if (next !== page) changes.push({ path: PLAYERS_PAGE, text: JSON.stringify(next, null, 2) + "\n" });
  return storage.commit(`Admin: Delete player "${String(p.name ?? slug)}"`, changes);
}

/* ---------------------------------------------------------------- districts */

const DISTRICTS = `${CONTENT}/districts.json`;

export async function readDistricts(): Promise<DistrictsContent> {
  const text = await getStorage().readText(DISTRICTS);
  if (!text) throw new ContentError("The districts settings are missing.");
  return DistrictsContent.parse(JSON.parse(text));
}

/** Saves the district list (names and order). A district's players and official stay as they are. */
export async function saveDistricts(list: unknown): Promise<{ commit: string }> {
  if (!Array.isArray(list)) throw new ContentError("The district list is missing.");
  const current = await readDistricts();
  const districts = list.map((x) => {
    const name = String((x as { name?: unknown })?.name ?? "").trim().replace(/\s+/g, " ");
    const slug = String((x as { slug?: unknown })?.slug ?? "") || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const official = String((x as { official?: unknown })?.official ?? "").trim();
    // Keep each district's arranged player order (it is saved on its own page).
    const order = current.districts.find((c) => c.slug === slug)?.order;
    return { slug, name, ...(official ? { official } : {}), ...(order?.length ? { order } : {}) };
  });
  for (const d of districts) if (!d.name || !SLUG.test(d.slug)) throw new ContentError("Each district needs a name (letters and spaces).");
  const officialIds = new Set((await readOfficialsFile()).officials.map((o) => String(o.id)));
  for (const d of districts) if (d.official && !officialIds.has(d.official)) throw new ContentError(`The official picked for ${d.name} no longer exists — pick another.`);
  const next = { ...current, districts };
  const check = DistrictsContent.safeParse(next);
  if (!check.success) throw new ContentError("Some details need fixing.", issuesOf(check.error));
  const commit = await getStorage().commit("Admin: Update the districts", [{ path: DISTRICTS, text: JSON.stringify(next, null, 2) + "\n" }]);
  return { commit };
}

/** Saves the order of a district's players on its page. */
export async function saveDistrictOrder(slug: string, list: unknown): Promise<{ commit: string }> {
  if (!Array.isArray(list) || list.some((x) => typeof x !== "string" || !SLUG.test(x))) throw new ContentError("The player order is missing.");
  const current = await readDistricts();
  const district = current.districts.find((d) => d.slug === slug);
  if (!district) throw new ContentError("This district no longer exists.");
  const order = [...new Set(list as string[])];
  const next = { ...current, districts: current.districts.map((d) => (d.slug === slug ? { ...d, order } : d)) };
  const check = DistrictsContent.safeParse(next);
  if (!check.success) throw new ContentError("Some details need fixing.", issuesOf(check.error));
  const commit = await getStorage().commit(`Admin: Arrange the ${district.name} players`, [{ path: DISTRICTS, text: JSON.stringify(next, null, 2) + "\n" }]);
  return { commit };
}

/* ---------------------------------------------------------------- officials */

const OFFICIALS_PAGE = `${CONTENT}/officials.json`;

type OfficialsFile = Record<string, unknown> & { officials: Array<Record<string, unknown>>; levels: Array<{ id: string; title: string; subtitle: string }> };

async function readOfficialsFile(): Promise<OfficialsFile> {
  const text = await getStorage().readText(OFFICIALS_PAGE);
  if (!text) throw new ContentError("The officials page settings are missing.");
  return JSON.parse(text);
}

export interface OfficialListItem {
  id: string;
  name: string;
  role: string;
  level: string;
  photo?: string;
  draft: boolean;
}

/** Every official (drafts included), in page order, with the levels they can belong to. */
export async function listOfficials(): Promise<{ levels: Array<{ id: string; title: string; subtitle: string }>; officials: OfficialListItem[] }> {
  const [f, d] = await Promise.all([readOfficialsFile(), readDistricts()]);
  return {
    // The Officials page's levels, then one per district (its main official, shown on the district's page).
    levels: [...f.levels.map((l) => ({ id: l.id, title: l.title, subtitle: l.subtitle })), ...d.districts.map((x) => ({ id: districtLevel(x.slug), title: x.name, subtitle: "District page" }))],
    officials: f.officials.map((o) => ({
      id: String(o.id),
      name: String(o.name),
      role: String(o.role),
      level: String(o.level),
      photo: (o.photo as { src?: string } | undefined)?.src,
      draft: o.draft === true,
    })),
  };
}

export async function readOfficial(id: string): Promise<Record<string, unknown> | null> {
  if (!SLUG.test(id)) return null;
  return (await readOfficialsFile()).officials.find((o) => o.id === id) ?? null;
}

/** Adds or edits an official (with any new photo), keeping their place in the order. */
export async function saveOfficial(input: { mode: "create" | "edit"; data: Record<string, unknown>; uploads?: Upload[] }): Promise<{ id: string; slug: string; commit: string; draft: boolean }> {
  const storage = getStorage();
  const data = clean({ ...input.data });
  const id = String(data.id ?? "");
  if (!SLUG.test(id) || id === "new") throw new ContentError("Choose a web address using lowercase letters, numbers and hyphens, e.g. first-last.");
  const parsed = Official.safeParse(data);
  if (!parsed.success) throw new ContentError("Some details need fixing.", issuesOf(parsed.error));
  const page = await readOfficialsFile();
  const districts = await readDistricts();
  if (!page.levels.some((l) => l.id === data.level) && !districts.districts.some((x) => districtLevel(x.slug) === data.level)) throw new ContentError("Choose India, Maharashtra or a district.");
  const at = page.officials.findIndex((o) => o.id === id);
  if (input.mode === "create" && at !== -1) throw new ContentError(`There is already an official with this web address (${id}). Choose another.`);
  if (input.mode === "edit" && at === -1) throw new ContentError("This official no longer exists — they may have been deleted.");
  const officials = [...page.officials];
  if (at === -1) officials.push(data);
  else officials[at] = data;
  const next = { ...page, officials };
  const check = OfficialsPageContent.safeParse(next);
  if (!check.success) throw new ContentError("Some details need fixing.", issuesOf(check.error));

  const text = JSON.stringify(next, null, 2) + "\n";
  const folder = `public/officials/${id}`;
  const used = (p: string) => text.includes("/" + p.replace(/^public\//, ""));
  const changes: Change[] = [{ path: OFFICIALS_PAGE, text }];
  for (const u of input.uploads ?? []) {
    if (!u.path.startsWith(`${folder}/`) || !/^[a-z0-9-]+\.webp$/.test(u.path.slice(folder.length + 1)) || !BLOB_ID.test(u.blob)) throw new ContentError("An uploaded photo is invalid — please upload it again.");
    if (used(u.path)) changes.push({ path: u.path, blob: u.blob });
  }
  const uploaded = new Set((input.uploads ?? []).map((u) => u.path));
  for (const old of await storage.list(folder)) if (!used(old) && !uploaded.has(old)) changes.push({ path: old, delete: true });

  const draft = data.draft === true;
  const commit = await storage.commit(`Admin: ${draft ? "Save draft" : input.mode === "create" ? "Add" : "Edit"} official "${String(data.name)}"`, changes);
  return { id, slug: id, commit, draft };
}

export async function deleteOfficial(id: string): Promise<string> {
  const page = await readOfficialsFile();
  const o = page.officials.find((x) => x.id === id);
  if (!o) throw new ContentError("This official no longer exists.");
  const storage = getStorage();
  const next = { ...page, officials: page.officials.filter((x) => x.id !== id) };
  const changes: Change[] = [{ path: OFFICIALS_PAGE, text: JSON.stringify(next, null, 2) + "\n" }, ...(await storage.list(`public/officials/${id}`)).map((x) => ({ path: x, delete: true as const }))];
  return storage.commit(`Admin: Delete official "${String(o.name)}"`, changes);
}

/** Saves the order of the officials (as shown on the page within each level). */
export async function reorderOfficials(ids: unknown): Promise<{ commit: string }> {
  if (!Array.isArray(ids)) throw new ContentError("The order is missing.");
  const page = await readOfficialsFile();
  const byId = new Map(page.officials.map((o) => [String(o.id), o]));
  if (ids.length !== byId.size || ids.some((i) => !byId.has(String(i)))) throw new ContentError("The list changed meanwhile — reload the page and try again.");
  const next = { ...page, officials: ids.map((i) => byId.get(String(i))!) };
  const commit = await getStorage().commit("Admin: Reorder the officials", [{ path: OFFICIALS_PAGE, text: JSON.stringify(next, null, 2) + "\n" }]);
  return { commit };
}
