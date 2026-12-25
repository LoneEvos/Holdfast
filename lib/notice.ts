// Reads FDA recall pages. No Cloudflare code here, so the collector and the tests can run it on any computer.
import { createHash } from "node:crypto";
import { announced } from "./changes.ts";

const PREFIX = "/safety/recalls-market-withdrawals-safety-alerts/";

const ENTITIES: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"', ndash: "-", mdash: "-", reg: "®", trade: "™", eacute: "é", frac12: "½" };
const decode = (s: string) =>
  s.replace(/&(#x?[0-9a-f]+|[a-z0-9]+);/gi, (m, e: string) => {
    if (e[0] !== "#") return ENTITIES[e.toLowerCase()] ?? m;
    const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });

/** Only FDA recall notices may be fetched, so a pasted link cannot point the server anywhere else. */
export function noticeId(raw: string): string {
  const url = new URL(raw);
  const slug = url.pathname.slice(PREFIX.length);
  if (url.hostname !== "www.fda.gov" || !url.pathname.startsWith(PREFIX) || !/^[a-z0-9-]+$/.test(slug)) {
    throw new Error("Only FDA recall notice links are accepted");
  }
  return slug;
}

export function parseNotice(html: string) {
  const main = html.match(/<main[\s\S]*<\/main>/)?.[0] ?? "";
  const text = decode(
    main
      .replace(/<(script|style|nav|figure)\b[\s\S]*?<\/\1>/g, " ")
      .replace(/\s+/g, " ")
      // Keep each table row on one line, or a product comes apart from its lot codes.
      .replace(/<tr\b.*?<\/tr>/g, (row) => row.replace(/<\/?(p|br|div|ul|ol|li|h\d)\b[^>]*>/g, " "))
      .replace(/<\/t[dh]>/g, " | ")
      .replace(/<(br|\/p|\/tr|\/li|\/h\d|\/dd|\/dt)\b[^>]*>/g, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n[\s]*/g, "\n");
  const title = decode(main.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)?.[1].replace(/<[^>]+>/g, "") ?? "").replace(/\s+/g, " ").trim();
  const from = text.search(/(^|\n) ?Summary ?\n/);
  const to = text.search(/\n ?(Company Contact Information|Content current as of)/);
  const body = text.slice(Math.max(0, from), to > from ? to : undefined).trim();
  const company = body.match(/Company Name: ?\n([^\n]+)/)?.[1].trim() ?? "";
  return { title, body, company, isFood: /Food & Beverages/.test(body) };
}

export type Notice = { id: string; link: string; title: string; company: string; body: string; source: string; isFood: boolean };
export type Statement = [sql: string, params: (string | null)[]];

export async function fetchNotice(url: string): Promise<Notice> {
  const id = noticeId(url);
  const link = `https://www.fda.gov${PREFIX}${id}`;
  const r = await fetch(link, { headers: { "user-agent": "Mozilla/5.0 (Pullback recall reader)" }, signal: AbortSignal.timeout(20_000) });
  if (!r.ok || !r.url.includes(id)) throw new Error(`The FDA site refused or moved this page (${r.status})`);
  const n = parseNotice(await r.text());
  if (!n.title || n.body.length < 200) throw new Error("This page does not look like a recall notice");
  return { id, link, source: "FDA announcement", ...n };
}

/** The recall links in FDA's feed (latest 20, newest first). */
export const feedLinks = (xml: string) => [...xml.matchAll(/<item>[\s\S]*?<link>([^<]+)<\/link>/g)].map((m) => decode(m[1]).trim().replace(/^http:/, "https:"));

export const versionHash = (body: string) => createHash("sha256").update(body.replace(/\s+/g, " ")).digest("hex");

/** A changed notice becomes a new version; an unchanged one changes nothing. Other products keep only their title, so they are not read again. */
export function saveNotice(n: Notice): Statement[] {
  const row: Statement = ["insert into notices (id, url, title, company, source, read_at) values (?1,?2,?3,?4,?5,datetime('now')) on conflict (id) do update set title = excluded.title, company = excluded.company, read_at = excluded.read_at", [n.id, n.link, n.title, n.company, n.source]];
  // ponytail: a page that goes back to an older text is not seen as a change. Then the last result stays, which never releases a hold.
  return n.isFood ? [row, ["insert into notice_versions (notice_id, hash, body) values (?1,?2,?3) on conflict do nothing", [n.id, versionHash(n.body), n.body]]] : [row];
}

/** Every FDA page we have, for toReread(). held: its recall is current and holds or questions a delivery. */
export const SAVED_PAGES = `select n.id, n.url, coalesce(n.read_at, v.fetched_at) read_at, v.fetched_at changed_at, substr(v.body, 1, 300) head,
  (select count(*) from notice_versions x where x.notice_id = n.id) versions,
  exists (select 1 from cases c join findings f on f.case_id = c.id where c.version_id = v.id and f.verdict <> 'no_match' and not exists (select 1 from cases x where x.reopens = c.id)) held
  from notices n left join notice_versions v on v.id = (select max(id) from notice_versions where notice_id = n.id) where n.source = 'FDA announcement'`;
export type SavedPage = { id: string; url: string; read_at: string | null; changed_at: string | null; head: string | null; versions: number; held: number };

const PER_RUN = 10; // half a minute each, so about 5 minutes
/** Food pages worth reading again, at most once a day: those behind a hold or check first, then those announced or changed in the last two weeks. */
export function toReread(pages: SavedPage[], now = Date.now()): string[] {
  const days = (utc: string) => (now - Date.parse(`${utc.replace(" ", "T")}Z`)) / 86_400_000;
  const recent = (p: SavedPage) => {
    const at = announced(p.head!);
    return (at !== null && (now - at) / 86_400_000 <= 14) || (p.versions > 1 && days(p.changed_at!) <= 14);
  };
  return pages
    .filter((p) => p.head && days(p.read_at!) >= 0.8 && (p.held || recent(p)))
    .sort((a, b) => b.held - a.held || a.read_at!.localeCompare(b.read_at!))
    .slice(0, PER_RUN)
    .map((p) => p.url);
}

/** Records when a source was last checked, and last worked. */
export const saveCheck = (source: string, error: string | null): Statement => [
  `insert into sources (name, checked_at, ok_at, error) values (?1, datetime('now'), case when ?2 is null then datetime('now') end, ?2)
   on conflict (name) do update set checked_at = excluded.checked_at, ok_at = coalesce(excluded.ok_at, ok_at), error = excluded.error`,
  [source, error],
];
