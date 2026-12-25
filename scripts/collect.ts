// Reads FDA recall announcements from this computer and saves them to the live database, which opens cases for them.
// The FDA site turns Cloudflare's network away, so the live site cannot do this itself.
// Use: npm run collect              new announcements in FDA's feed, and up to 10 known pages that may have changed
//      npm run collect -- <link>    one or more FDA recall links
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { feedLinks, fetchNotice, noticeId, SAVED_PAGES, saveCheck, saveNotice, toReread, type SavedPage, type Statement } from "../lib/notice.ts";

const FEED = "https://www.fda.gov/about-fda/contact-fda/stay-informed/rss-feeds/recalls/rss.xml";
const PAUSE = 30_000; // the pace fda.gov/robots.txt asks for

function database(...args: string[]) {
  const r = spawnSync(process.execPath, ["node_modules/wrangler/bin/wrangler.js", "d1", "execute", "DB", "--remote", "--yes", "--json", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`The live database could not be used: ${r.stdout}${r.stderr}`);
  return r.stdout;
}

const literal = (s: string | null) => (s === null ? "null" : `'${s.replaceAll("\0", "").replaceAll("'", "''")}'`);
function save(statements: Statement[]) {
  mkdirSync(".wrangler", { recursive: true });
  writeFileSync(".wrangler/collect.sql", statements.map(([sql, params]) => sql.replace(/\?(\d)/g, (_, k) => literal(params[k - 1])) + ";").join("\n"));
  database("--file", ".wrangler/collect.sql");
}

async function toRead() {
  const r = await fetch(FEED, { headers: { "user-agent": "Mozilla/5.0 (Pullback recall reader)" }, signal: AbortSignal.timeout(20_000) });
  const links = r.ok ? feedLinks(await r.text()) : [];
  if (!links.length) throw new Error(`The FDA feed could not be read (${r.status})`);
  const pages: SavedPage[] = JSON.parse(database("--command", SAVED_PAGES.replace(/\s+/g, " ")))[0].results;
  const saved = new Set(pages.map((n) => n.id));
  const fresh = links.filter((l) => !saved.has(noticeId(l)));
  const again = toReread(pages);
  console.log(`${links.length} in the feed, ${fresh.length} new. ${again.length} known page(s) to read again`);
  return [...fresh, ...again];
}

const given = process.argv.slice(2);
const statements: Statement[] = [];
let failed: string | null = null;
try {
  // The feed counts as a page too, so the first notice also waits when we read it.
  const urls = given.length ? given : await toRead();
  for (const [i, url] of urls.entries()) {
    if (i || !given.length) await new Promise((r) => setTimeout(r, PAUSE));
    try {
      const n = await fetchNotice(url);
      statements.push(...saveNotice(n));
      console.log(`${n.isFood ? "Read" : "Not food"}: ${n.title}`);
    } catch (e) {
      // Oldest links drop out of the feed, so a failed page is reported, and tried again on the next run.
      failed = `${url}: ${(e as Error).message}`;
      console.error(`Failed: ${failed}`);
    }
  }
} catch (e) {
  failed = (e as Error).message;
  console.error(failed);
}
if (!given.length) statements.push(saveCheck("FDA announcement", failed));
if (statements.length) save(statements);
console.log("Saved to the live database");
if (failed) process.exitCode = 1;
