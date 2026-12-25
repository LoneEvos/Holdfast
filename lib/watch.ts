import { env } from "cloudflare:workers";
import { lines } from "./bakery.ts";
import { CURRENT, openCase, places, RUNS_TODAY } from "./cases.ts";
import { q, qAll, type Row } from "./db.ts";
import { fault } from "./practice.ts";
import { saveCheck, saveNotice, versionHash } from "./notice.ts";
import { productText, toNotices, type OpenFdaRecord } from "./openfda.ts";
import { ASK_CODE, shortlist } from "./rules.ts";

const CHECK_EVERY_DAYS = 0.25; // openFDA is updated about once a week
const OPEN_PER_TICK = 1; // one recall alone can fill Gemini's free 15 requests a minute

/**
 * Runs every 30 minutes. The free plan allows about 10 ms of computing each time, so everything is looked up in one trip
 * and one tick does one job: read openFDA, or sort new recalls, or open a case. Whatever fails is tried again by a later tick.
 */
export async function watch() {
  const [[source], fresh, unfinished, related, [{ n: today }]] = await qAll([
    ["select julianday('now') - julianday(ok_at) days from sources where name = 'openFDA'", []],
    // Recalls that have not had the word test yet.
    [`select v.id, v.notice_id, v.body from notice_versions v left join cases c on c.version_id = v.id
      where c.id is null and v.related is null order by v.id desc limit 20`, []],
    // Cases that need a push: quiet or lost runs, runs that never got a turn, and failed runs up to three tries.
    [`select version_id, status from cases c where (status in ('new','open')
      or (status = 'failed' and (select count(*) from runs r where r.case_id = c.id) < 3)) and ${CURRENT} order by id desc limit 20`, []],
    // The newest version of the newest related recall that has no case yet.
    [`select v.id version_id, 'new' status from notice_versions v left join cases c on c.version_id = v.id
      where c.id is null and v.related = 1 and v.id = (select max(id) from notice_versions where notice_id = v.notice_id) order by v.id desc limit ${OPEN_PER_TICK}`, []],
    [RUNS_TODAY, []],
    ...resetDemo(),
  ]);
  const days: number | null = source?.days ?? null;
  if ((days === null || days > CHECK_EVERY_DAYS) && (await readOpenFda(days))) return;
  if (fresh.length) return sort(fresh);
  await open([...unfinished, ...related], Math.min(OPEN_PER_TICK, Number(env.AUTO_RUNS_PER_DAY) - today));
}

/**
 * Everyone who tries the demo shares one café, so what visitors enter is cleared again after a while. Decisions stop counting by themselves
 * (see overview), codes are removed here. Set DEMO_RESET_MINUTES to "" for a real kitchen, where both must stay.
 */
function resetDemo(): [string, unknown[]][] {
  if (!env.DEMO_RESET_MINUTES) return [];
  const old = "(select line_id from labels where at < strftime('%Y-%m-%d %H:%M:%f', 'now', ?1))";
  const age = [`-${env.DEMO_RESET_MINUTES} minutes`];
  return [
    [`update findings set verdict = 'check', reason = 'Same product, but the code on its label is not known' where ask = '${ASK_CODE}' and line_id in ${old}`, age],
    [`delete from labels where line_id in ${old}`, age],
  ];
}

async function records(search: string) {
  if (fault() === "feed") throw new Error("openFDA is switched off for this practice run");
  const r = await fetch(`${env.OPENFDA_URL}?search=${search}&limit=1000`, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`openFDA answered ${r.status}`);
  const { meta, results } = await r.json<{ meta?: { results?: { total?: number } }; results: OpenFdaRecord[] }>();
  if ((meta?.results?.total ?? 0) > results.length) throw new Error("openFDA sent only part of the records");
  return results;
}

/** Returns false when openFDA could not be read. That must not stop the work on recalls we already have. */
export async function readOpenFda(days: number | null) {
  try {
    // Always two extra weeks, because records are changed after they are published. Longer after an outage.
    const back = days === null ? 30 : Math.min(Math.ceil(days) + 14, 90);
    const day = (ago: number) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10).replaceAll("-", "");
    const found = toNotices(await records(`report_date:[${day(back)}+TO+${day(0)}]`));
    const saved = new Set((await q("select notice_id || hash k from notice_versions where notice_id in (select value from json_each(?1))", [JSON.stringify(found.map((n) => n.id))])).map((r) => r.k));
    const news = found.filter((n) => !saved.has(n.id + versionHash(n.body)));
    // The products of one recall can be published weeks apart, so these dates may hold only some of them.
    // New and changed recalls are read whole, or a product that is merely older would look as if it had been removed.
    const whole = news.length ? toNotices(await records(`event_id:(${news.map((n) => `"${n.id.slice("openfda-".length)}"`).join("+")})`)) : [];
    // Never call it read when a new recall is missing from the second answer.
    if (news.some((n) => !whole.some((w) => w.id === n.id))) throw new Error("openFDA left out a new recall");
    await qAll([...whole.flatMap(saveNotice), saveCheck("openFDA", null)]);
  } catch (e) {
    console.error(e);
    await qAll([saveCheck("openFDA", (e as Error).message)]);
    return false;
  }
  return true;
}

/** The same word test the Matcher uses, on everything the notice says about its products. No shared word means no AI is needed. */
async function sort(fresh: Row[]) {
  const unrelated = fresh.filter((v) => !shortlist(productText(v.notice_id, v.body), lines).length).map((v) => v.id as number);
  const at = unrelated.length ? await places(unrelated) : new Map<number, never>();
  await qAll(
    fresh.flatMap((v): [string, unknown[]][] => {
      const { newer, earlier } = at.get(v.id) ?? {};
      if (newer) return [["update notice_versions set related = 0 where id = ?1", [v.id]]];
      // An earlier hold or check never ends here. Such an update gets a run, which passes the hold to a person without AI.
      if (!at.has(v.id) || earlier?.touched) return [["update notice_versions set related = 1 where id = ?1", [v.id]]];
      return [
        ["insert into cases (version_id, status, finished_at, reopens) values (?1, 'done', datetime('now'), ?2) on conflict do nothing", [v.id, earlier?.case_id ?? null]],
        [`insert into trace (case_id, key, agent, summary) select id, 'shortlist', 'Matcher', ?2 from cases where version_id = ?1 on conflict do nothing`, [v.id, `0 of ${lines.length} deliveries share a word with this notice`]],
      ];
    }),
  );
}

async function open(waiting: Row[], left: number) {
  for (const c of waiting) {
    // Work already under way is always looked after, even when today's allowance for new runs is used up.
    if (left <= 0 && c.status !== "open") continue;
    try {
      if ((await openCase(c.version_id)).started) left--;
    } catch (e) {
      console.error(e);
    }
  }
}
