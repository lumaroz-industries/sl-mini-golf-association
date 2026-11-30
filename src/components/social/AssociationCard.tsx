import Link from "next/link";
import { SocialIcon } from "@/components/ui/SocialIcon";
import a from "./AssociationCard.module.css";

export interface Association {
  name: string;
  /** The district or city, e.g. "Chandrapur". */
  place?: string;
  url: string;
  handle?: string;
  /** The district's page on this site, when it has one. */
  districtHref?: string;
}

/** Two letters for the emblem: "Chandrapur" → "CH", "Pune" → "PU". */
const mark = (place: string) => place.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase();

/**
 * A district association's card, the same design for every district: emblem,
 * place, name and Instagram @id, with links to follow it and (when the district
 * has a page here) to its players. Used on Social Media and on district pages.
 */
export function AssociationCard({ name, place, url, handle, districtHref }: Association) {
  return (
    <article className={a.card}>
      <span className={a.shine} aria-hidden="true" />
      <div className={a.top}>
        <span className={a.emblem} aria-hidden="true">
          <span>{mark(place ?? name)}</span>
        </span>
        <span className={a.ig} aria-hidden="true">
          <SocialIcon platform="instagram" size={18} />
        </span>
      </div>
      <p className={a.place}>
        <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
          <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" />
          <circle cx="12" cy="9.5" r="2.5" />
        </svg>
        {place ? `${place} · Association` : "Association"}
      </p>
      <h3 className={a.name}>{name}</h3>
      {handle && <p className={a.handle}>{handle}</p>}
      <div className={a.actions}>
        <a className={a.follow} href={url} target="_blank" rel="noopener noreferrer">
          Follow on Instagram <span aria-hidden="true">↗</span>
          <span className="visually-hidden"> (opens in a new tab)</span>
        </a>
        {districtHref && (
          <Link className={a.players} href={districtHref}>
            Players <span aria-hidden="true">→</span>
          </Link>
        )}
      </div>
    </article>
  );
}
