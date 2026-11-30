import type { MetadataRoute } from "next";
import { navigation } from "@/config/navigation";
import { getAlbums, getArticles, getDistrictsContent, getPlayers, getUpdates } from "@/content/repository";
import { getBaseUrl } from "@/lib/site-url";

/** Live routes, articles, updates and gallery albums (with images); placeholders are excluded. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [base, articles, updates, albums, players, districts] = await Promise.all([getBaseUrl(), getArticles(), getUpdates(), getAlbums(), getPlayers(), getDistrictsContent()]);
  const pages: MetadataRoute.Sitemap = navigation
    .filter((item) => item.status === "live")
    .map((item) => ({ url: new URL(item.href, base).toString(), changeFrequency: "monthly", priority: item.href === "/" ? 1 : 0.7 }));
  const posts: MetadataRoute.Sitemap = articles.map((a) => ({
    url: new URL(`/articles/${a.slug}`, base).toString(),
    lastModified: a.updatedAt ?? a.publishedAt,
    changeFrequency: "yearly",
    priority: 0.6,
  }));
  const news: MetadataRoute.Sitemap = updates.map((u) => ({
    url: new URL(`/updates/${u.slug}`, base).toString(),
    lastModified: u.publishedAt,
    changeFrequency: "yearly",
    priority: 0.5,
  }));
  const galleries: MetadataRoute.Sitemap = albums.map((a) => ({
    url: new URL(`/gallery/${a.slug}`, base).toString(),
    lastModified: a.date,
    changeFrequency: "monthly",
    priority: 0.5,
    images: a.photos.slice(0, 50).map((p) => new URL(p.src, base).toString()),
  }));
  const people: MetadataRoute.Sitemap = players.map((p) => ({ url: new URL(`/players/${p.slug}`, base).toString(), changeFrequency: "monthly", priority: 0.6 }));
  const places: MetadataRoute.Sitemap = districts.districts.map((x) => ({ url: new URL(`/players/districts/${x.slug}`, base).toString(), changeFrequency: "monthly", priority: 0.6 }));
  return [...pages, ...places, ...people, ...posts, ...news, ...galleries];
}
