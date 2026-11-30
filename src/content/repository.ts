/**
 * Content repository — the ONLY way UI code reads editable content.
 *
 * Today the data comes from local JSON files (./sources/local). When the
 * admin CMS is built, replace the `source` implementation with a database
 * or API-backed one; the function signatures and returned types stay the
 * same, so no component needs to change.
 */
import "server-only";
import { cache } from "react";
import { deriveHandle } from "@/config/social-platforms";
import { z } from "zod";
import { ArticleCategory, ArticlesPageContent, DistrictsContent, districtLevel, GalleryPageContent, OfficialsPageContent, PlayersPageContent, type PlayerSection, UpdatesPageContent, ContactContent, HomeContent, Person, SiteSettings, SocialPageContent, type ImageAsset, type SocialLink } from "./schema";
import { loadArticles, type RawArticle } from "./articles";
import { loadUpdates, type RawUpdate } from "./updates";
import { loadGallery, type GalleryAlbum } from "./gallery";
import { loadPlayers } from "./players";
import siteJson from "./sources/local/site.json";
import homeJson from "./sources/local/home.json";
import peopleJson from "./sources/local/people.json";
import contactJson from "./sources/local/contact.json";
import socialJson from "./sources/local/social.json";
import articlesPageJson from "./sources/local/articles.json";
import articleCategoriesJson from "./sources/local/article-categories.json";
import updatesPageJson from "./sources/local/updates.json";
import galleryPageJson from "./sources/local/gallery.json";
import playersJson from "./sources/local/players.json";
import officialsJson from "./sources/local/officials.json";
import districtsJson from "./sources/local/districts.json";

interface ContentSource {
  site(): Promise<unknown>;
  home(): Promise<unknown>;
  people(): Promise<unknown>;
  contact(): Promise<unknown>;
  socialPage(): Promise<unknown>;
  articlesPage(): Promise<unknown>;
  articleCategories(): Promise<unknown>;
  articles(): Promise<RawArticle[]>;
  updatesPage(): Promise<unknown>;
  updates(): Promise<RawUpdate[]>;
  galleryPage(): Promise<unknown>;
  gallery(): Promise<GalleryAlbum[]>;
  players(): Promise<unknown>;
}

const localSource: ContentSource = {
  site: async () => siteJson,
  home: async () => homeJson,
  people: async () => peopleJson,
  contact: async () => contactJson,
  socialPage: async () => socialJson,
  articlesPage: async () => articlesPageJson,
  articleCategories: async () => articleCategoriesJson,
  articles: loadArticles,
  updatesPage: async () => updatesPageJson,
  updates: loadUpdates,
  galleryPage: async () => galleryPageJson,
  gallery: loadGallery,
  players: async () => playersJson,
};

const source: ContentSource = localSource;

function parse<T extends z.ZodType>(schema: T, data: unknown, label: string): z.infer<T> {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new Error(`Invalid ${label} content:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}

export const getSiteSettings = cache(async (): Promise<SiteSettings> =>
  parse(SiteSettings, await source.site(), "site settings"),
);

export const getHomeContent = cache(async (): Promise<HomeContent> =>
  parse(HomeContent, await source.home(), "homepage"),
);

export const getContactContent = cache(async (): Promise<ContactContent> =>
  parse(ContactContent, await source.contact(), "contact page"),
);

export const getSocialPageContent = cache(async (): Promise<SocialPageContent> =>
  parse(SocialPageContent, await source.socialPage(), "social media page"),
);

export const getPeople = cache(async (): Promise<Person[]> =>
  parse(z.array(Person), await source.people(), "people"),
);

/**
 * Each person's Instagram, taken from the Social Media page's list
 * (social.json → accounts with a personId), so a handle lives in one place.
 */
export const getPeopleInstagram = cache(async (): Promise<Record<string, { url: string; handle: string }>> => {
  const { accounts } = await getSocialPageContent();
  const out: Record<string, { url: string; handle: string }> = {};
  for (const a of accounts) {
    if (a.platform === "instagram" && a.personId && !out[a.personId]) out[a.personId] = { url: a.url, handle: a.handle ?? deriveHandle("instagram", a.url) ?? "Instagram" };
  }
  return out;
});

/** Finish used for a person across the site (gold, diamond …) and their cut-out photo, from their Social Media card. */
export type PersonFinish = "diamond" | "gold" | "silver" | "tricolor" | "maroon" | "orange";
export const getPeopleStyle = cache(async (): Promise<Record<string, { finish?: PersonFinish; cutout?: ImageAsset }>> => {
  const { accounts } = await getSocialPageContent();
  const out: Record<string, { finish?: PersonFinish; cutout?: ImageAsset }> = {};
  for (const a of accounts) {
    if (!a.personId || out[a.personId]) continue;
    if (a.spotlight || a.cutout) out[a.personId] = { finish: a.spotlight, cutout: a.cutout };
  }
  return out;
});

export async function getPeopleByIds(ids: string[]): Promise<Person[]> {
  const people = await getPeople();
  return ids.map((id) => {
    const person = people.find((p) => p.id === id);
    if (!person) throw new Error(`Unknown person id "${id}" referenced in content`);
    return person;
  });
}

/** Only platforms with an official URL are returned — others stay hidden. */
export async function getActiveSocialLinks(): Promise<Array<SocialLink & { url: string }>> {
  const { social } = await getSiteSettings();
  return social.filter((s): s is SocialLink & { url: string } => Boolean(s.url));
}

/* ---------------------------------------------------------------- articles */

export const getArticlesPageContent = cache(async (): Promise<ArticlesPageContent> =>
  parse(ArticlesPageContent, await source.articlesPage(), "articles page"),
);

export const getArticleCategories = cache(async (): Promise<ArticleCategory[]> =>
  parse(z.array(ArticleCategory), await source.articleCategories(), "article categories"),
);

export interface ArticleAuthorView {
  name: string;
  role?: string;
  bio?: string;
  photo?: ImageAsset;
}

export interface Article extends Omit<RawArticle, "category" | "author"> {
  category: ArticleCategory;
  author: ArticleAuthorView;
}

/** Published articles, newest first, with category and author resolved. */
export const getArticles = cache(async (): Promise<Article[]> => {
  const [raw, categories, people] = await Promise.all([source.articles(), getArticleCategories(), getPeople()]);
  return raw.map((a) => {
    const category = categories.find((c) => c.id === a.category);
    if (!category) throw new Error(`Article "${a.slug}": unknown category "${a.category}". Use one of: ${categories.map((c) => c.id).join(", ")}.`);
    let author: ArticleAuthorView;
    if ("personId" in a.author) {
      const id = a.author.personId;
      const p = people.find((x) => x.id === id);
      if (!p) throw new Error(`Article "${a.slug}": unknown author personId "${id}".`);
      author = { name: p.name, role: p.role, photo: p.portrait };
    } else {
      author = { name: a.author.name, bio: a.author.bio, photo: a.author.photo };
    }
    return { ...a, category, author };
  });
});

export async function getArticle(slug: string): Promise<Article | undefined> {
  return (await getArticles()).find((a) => a.slug === slug);
}

/** Same-category articles first, then the most recent others. */
export async function getRelatedArticles(article: Article, limit = 3): Promise<Article[]> {
  const others = (await getArticles()).filter((a) => a.slug !== article.slug);
  const same = others.filter((a) => a.category.id === article.category.id);
  return [...same, ...others.filter((a) => a.category.id !== article.category.id)].slice(0, limit);
}

/* ----------------------------------------------------------------- updates */

export const getUpdatesPageContent = cache(async (): Promise<UpdatesPageContent> =>
  parse(UpdatesPageContent, await source.updatesPage(), "updates page"),
);

export interface Update extends Omit<RawUpdate, "article"> {
  /** Plain-text summary for previews and the feed. */
  summaryText: string;
  article?: Article;
}

function plainSummary(markdown: string): string {
  const para = markdown
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .find((p) => p && !p.startsWith("#") && !p.startsWith("!") && !/^https?:\/\/\S+$/.test(p));
  const text = (para ?? "")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`>#]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return text.length > 200 ? `${text.slice(0, 197).replace(/\s+\S*$/, "")}…` : text;
}

/** Published updates, newest first, with linked articles resolved. */
export const getUpdates = cache(async (): Promise<Update[]> => {
  const [raw, articles] = await Promise.all([source.updates(), getArticles()]);
  return raw.map((u) => {
    let article: Article | undefined;
    if (u.article) {
      article = articles.find((a) => a.slug === u.article);
      if (!article) throw new Error(`Update "${u.slug}": linked article "${u.article}" is not a published article.`);
    }
    return { ...u, article, summaryText: u.summary ?? plainSummary(u.body) };
  });
});

export async function getUpdate(slug: string): Promise<Update | undefined> {
  return (await getUpdates()).find((u) => u.slug === slug);
}

/* ----------------------------------------------------------------- gallery */

export type { GalleryAlbum, GalleryPhoto } from "./gallery";
export { GALLERY_CATEGORIES } from "./gallery";

export const getGalleryPageContent = cache(async (): Promise<GalleryPageContent> =>
  parse(GalleryPageContent, await source.galleryPage(), "gallery page"),
);

/** Published albums with photos, newest first. */
export const getAlbums = cache(async (): Promise<GalleryAlbum[]> => source.gallery());

export async function getAlbum(slug: string): Promise<GalleryAlbum | undefined> {
  return (await getAlbums()).find((a) => a.slug === slug);
}

/* ----------------------------------------------------------------- players */

/** The Officials page: its sections and the published officials. */
export const getOfficialsPageContent = cache(async (): Promise<OfficialsPageContent> => {
  const c = parse(OfficialsPageContent, officialsJson, "officials page");
  return { ...c, officials: c.officials.filter((o) => !o.draft) };
});

export const getPlayersPageContent = cache(async (): Promise<PlayersPageContent> =>
  parse(PlayersPageContent, await source.players(), "players page"),
);

/** All published players, A–Z. */
export const getPlayers = cache(async () => loadPlayers());

export async function getPlayer(slug: string) {
  return (await getPlayers()).find((p) => p.slug === slug);
}

/** The districts with their own page under Players, in the admins' order. */
export const getDistrictsContent = cache(async (): Promise<DistrictsContent> => parse(DistrictsContent, districtsJson, "districts"));

export async function getDistrict(slug: string) {
  return (await getDistrictsContent()).districts.find((d) => d.slug === slug);
}

/** Same district name, ignoring case and spaces ("chandrapur " = "Chandrapur"). */
export const sameDistrict = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * A district's players (published): in the order arranged in the admin, then
 * anyone not arranged yet — International, then National, then State, A–Z.
 */
export async function getDistrictPlayers(district: { name: string; order?: string[] }) {
  const level = { international: 0, national: 1, state: 2 } as const;
  const at = new Map((district.order ?? []).map((slug, i) => [slug, i]));
  const rank = (slug: string) => at.get(slug) ?? Infinity;
  return (await getPlayers())
    .filter((p) => sameDistrict(p.district, district.name))
    .sort((a, b) => rank(a.slug) - rank(b.slug) || level[a.card ?? "state"] - level[b.card ?? "state"] || a.name.localeCompare(b.name));
}

/** A district's main official(s): the official picked for it, then any official at the district's level. */
export async function getDistrictOfficials(slug: string) {
  const [district, { officials }] = await Promise.all([getDistrict(slug), getOfficialsPageContent()]);
  const picked = officials.filter((o) => o.id === district?.official);
  return [...picked, ...officials.filter((o) => o.level === districtLevel(slug) && o.id !== district?.official)];
}

/** A level section's players (International, National or State), in the admins' order (unknown or draft players are left out). */
export async function getSectionPlayers(section: PlayerSection) {
  const [content, players] = await Promise.all([getPlayersPageContent(), getPlayers()]);
  return content[section].players.flatMap((slug) => players.filter((p) => p.slug === slug));
}

/** The Top 7 line-up resolved to player records (unknown or draft players leave an empty place). */
export async function getTopSeven() {
  const [content, players] = await Promise.all([getPlayersPageContent(), getPlayers()]);
  return content.featured.flatMap((f) => {
    const player = players.find((p) => p.slug === f.slug);
    return player ? [{ ...f, player }] : [];
  });
}

