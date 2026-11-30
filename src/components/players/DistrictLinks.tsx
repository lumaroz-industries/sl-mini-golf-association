import Link from "next/link";
import hero from "@/components/hero/Hero.module.css";
import s from "./International.module.css";
import d from "./District.module.css";

/** "Players by district" on the Players page: one button per district, each opening its page. */
export function DistrictLinks({ kicker, heading, intro, districts }: { kicker: string; heading: string; intro: string; districts: Array<{ slug: string; name: string; players: number }> }) {
  if (districts.length === 0) return null;
  const words = heading.trim().split(/\s+/);
  const last = words.pop();
  return (
    <section className={s.section} id="districts" data-theme="state" aria-labelledby="districts-title">
      <div className={s.glow} aria-hidden="true" />
      <header className={`container ${s.head}`}>
        <span className={s.kicker}>
          <i aria-hidden="true">◆</i>
          {kicker}
          <span className={s.count}>{districts.length}</span>
        </span>
        <h2 id="districts-title" className={s.title}>
          {words.join(" ")} <span className={hero.outline}>{last}</span>
        </h2>
        <p className={s.intro}>{intro}</p>
      </header>
      <ul className={`container ${d.links}`}>
        {districts.map((x) => (
          <li key={x.slug}>
            <Link href={`/players/districts/${x.slug}`} className={d.link}>
              <span className={d.pin} aria-hidden="true">
                <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21Z" />
                  <circle cx="12" cy="9.5" r="2.5" />
                </svg>
              </span>
              <span className={d.linkText}>
                <b>{x.name}</b>
                <small>
                  {x.players} player{x.players === 1 ? "" : "s"}
                </small>
              </span>
              <span className={d.arrow} aria-hidden="true">
                →
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
