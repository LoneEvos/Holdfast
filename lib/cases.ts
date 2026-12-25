import { env } from "cloudflare:workers";
import { batches, lines, recipes } from "./bakery.ts";
import { place, type Changes, type Page } from "./changes.ts";
import { q, qAll } from "./db.ts";
import { REASONS, ROLES } from "./people.ts";
import { fault } from "./practice.ts";
import { ASK_CODE, trace } from "./rules.ts";

export class DailyLimit extends Error {}

export const RUNS_TODAY = "select count(*) n from runs where at > datetime('now', '-1 day')";

/** False when the run failed, was stopped, or no longer exists. */
async function isAlive(runId: string | null) {
  if (!runId) return false;
  try {
    const { status } = await (await env.RECALL.get(runId)).status();
    return ["queued", "running", "waiting", "paused", "waitingForPause"].includes(status);
  } catch (e) {
    if (!/not.?found/i.test((e as Error).message)) throw e;
    // The id ends with its start time. For the first minute, another request may still be creating the run.
    return Date.now() - Number(runId.split("-").pop()) < 60_000;
  }
}

const QUIET_MS = 10 * 60_000; // twice the longest a single AI step may take

/** Cloudflare resumes interrupted runs itself. If one goes quiet anyway, pausing and resuming replays it from its last saved step. */
async function wakeIfQuiet(caseId: number, runId: string) {
  const [{ at }] = await q("select max(at) at from trace where case_id = ?1", [caseId]);
  const last = Math.max(at ? Date.parse(`${at}Z`) : 0, Number(runId.split("-").pop()));
  if (Date.now() - last < QUIET_MS) return;
  const run = await env.RECALL.get(runId);
  if ((await run.status()).status !== "paused") await run.pause();
  // Only a run that has fully paused is replayed. If it is still busy after 5 seconds, resuming just cancels the pause.
  for (let i = 0; i < 10 && (await run.status()).status !== "paused"; i++) await new Promise((r) => setTimeout(r, 500));
  await run.resume();
  console.warn(`Woke quiet run ${runId}`);
}

/** Where these notice versions stand among the other saved pages of the same recall. The database narrows them down, place() decides. */
export async function places(versionIds: number[]) {
  // ponytail: company names must start with the same five letters. A missed link only means two separate cases.
  const pages = (await q(
    `select me.id me, v.id version_id, v.notice_id, v.body, n.title, n.company, n.source, c.id case_id,
      exists (select 1 from cases x where x.reopens = c.id) superseded, ${TOUCHED} touched
      from notice_versions me join notices mine on mine.id = me.notice_id
      join notices n on n.id = mine.id or (n.source = mine.source and n.source = 'FDA announcement' and lower(substr(n.company, 1, 5)) = lower(substr(mine.company, 1, 5)))
      join notice_versions v on v.notice_id = n.id left join cases c on c.version_id = v.id
      where me.id in (select value from json_each(?1))`,
    [JSON.stringify(versionIds)],
  )) as (Page & { me: number; title: string })[];
  return new Map(versionIds.map((id) => {
    const around = pages.filter((p) => p.me === id);
    return [id, place(around.find((p) => p.version_id === id)!, around, lines)];
  }));
}

/**
 * Opens one case per notice version. Asking again returns the same case and starts nothing,
 * unless its run failed or was lost. Then it runs again and keeps every hold already placed.
 * When the recall changed since, this leads to the newest case instead.
 */
export async function openCase(versionId: number): Promise<{ id: number; started: boolean }> {
  const [c] = await q("select c.id, c.status, c.run_id, (select n.version_id from cases n where n.reopens = c.id) newer from cases c where c.version_id = ?1", [versionId]);
  if (c?.newer) return openCase(c.newer);
  if (c?.status === "done") return { id: c.id, started: false };
  if (c?.status === "open" && (await isAlive(c.run_id))) {
    await wakeIfQuiet(c.id, c.run_id);
    return { id: c.id, started: false };
  }
  // This needs a run, so first see whether a newer page has replaced this one.
  const { newer, earlier } = (await places([versionId])).get(versionId)!;
  if (newer) {
    const opened = await openCase(newer.version_id);
    await qAll([
      ["update notice_versions set related = 0 where id = ?1", [versionId]],
      [`insert into trace (case_id, key, agent, summary) select ?1, 'older:' || v.id, 'Matcher', 'An older notice of this recall needs no run of its own: ' || n.title
        from notice_versions v join notices n on n.id = v.notice_id where v.id = ?2 on conflict do nothing`, [opened.id, versionId]],
    ]);
    return opened;
  }
  if (!c) {
    // The earlier holds and checks are copied in the same trip, so there is no moment without them.
    await qAll([
      ["insert into cases (version_id, reopens) values (?1, ?2) on conflict do nothing", [versionId, earlier?.case_id ?? null]],
      [`insert into findings (case_id, line_id, verdict, reason, quote, ask, kept_from)
        select c.id, f.line_id, f.verdict, f.reason, f.quote, f.ask, coalesce(f.kept_from, f.case_id)
        from cases c join findings f on f.case_id = c.reopens where c.version_id = ?1 and f.verdict <> 'no_match' on conflict do nothing`, [versionId]],
    ]);
    // Read it back: another request may have opened this case, or reopened the same earlier one, at the same moment.
    return openCase(versionId);
  }
  const id = c.id as number;
  // ponytail: one shared limit for all visitors, so one person can use up the day. Count per visitor if that happens.
  const [today] = await q(RUNS_TODAY);
  if (today.n >= Number(fault() ? env.PRACTICE_PER_DAY : env.RUNS_PER_DAY)) throw new DailyLimit();
  // Only one of several simultaneous requests wins this update.
  const runId = `${fault() ? "practice" : "case"}-${id}-${Date.now()}`;
  const [won] = await q("update cases set status = 'open', error = null, run_id = ?4 where id = ?1 and status = ?2 and run_id is ?3 returning id", [id, c.status, c.run_id, runId]);
  if (!won) return { id, started: false };
  await q("insert into runs (case_id) values (?1)", [id]);
  try {
    await env.RECALL.create({ id: runId, params: { caseId: id, fault: fault() } });
  } catch (e) {
    await q("update cases set status = 'failed', error = 'The run could not be started' where id = ?1", [id]);
    throw e;
  }
  return { id, started: true };
}

const TOUCHED = "exists (select 1 from findings f where f.case_id = c.id and (f.verdict <> 'no_match' or f.ask <> ''))"; // a delivery cleared by its label stays visible, so the code can be corrected
export const CURRENT = "not exists (select 1 from cases n where n.reopens = c.id)";

/** The free plan allows 10 ms of computing per request, so the database does the heavy part and only 12 cases are shown.
 * Everything the page shows: cases that need attention, recalls with no match, recalls still waiting, and how fresh each source is. */
export async function overview() {
  const shown = `select c.id from cases c where (c.status <> 'done' or ${TOUCHED}) and ${CURRENT} order by c.id desc limit 12`;
  const [cases, findings, holds, clear, [counts], sources, earlier, decisions] = await qAll([
    [`select c.id, c.status, c.created_at, c.changes, coalesce(json_extract(c.facts, '$.hazard'), '') hazard, n.title, n.url, n.source, (select count(*) from trace t where t.case_id = c.id) steps
      from cases c join notice_versions v on v.id = c.version_id join notices n on n.id = v.notice_id where c.id in (${shown}) order by c.id desc`, []],
    [`select f.*, l.code label, l.how, l.confirmed from findings f left join labels l on l.line_id = f.line_id where f.case_id in (${shown}) order by f.line_id`, []],
    ["select line_id, min(case_id) first from findings where verdict = 'hold' and case_id not in (select reopens from cases where reopens is not null) group by line_id", []],
    [`select n.title, n.url, n.source from cases c join notice_versions v on v.id = c.version_id join notices n on n.id = v.notice_id
      where c.status = 'done' and not ${TOUCHED} and ${CURRENT} order by c.id desc limit 20`, []],
    // Waiting: the newest version of a notice has no case, and no newer page has replaced it.
    [`select (select count(*) from cases c where c.status = 'done' and not ${TOUCHED} and ${CURRENT}) clear,
      (select count(*) from notice_versions v where v.id = (select max(id) from notice_versions where notice_id = v.notice_id)
        and v.related is not 0 and not exists (select 1 from cases c where c.version_id = v.id)) waiting`, []],
    ["select name, checked_at, ok_at, error is not null failing from sources order by name", []],
    // The cases each shown case replaced, newest first.
    [`with recursive chain (top, id) as (select c.id, c.reopens from cases c where c.id in (${shown}) and c.reopens is not null
        union all select chain.top, c.reopens from chain join cases c on c.id = chain.id where c.reopens is not null)
      select chain.top, c.id, n.title, n.url, v.fetched_at read_at, (select count(*) from trace t where t.case_id = c.id) steps
      from chain join cases c on c.id = chain.id join notice_versions v on v.id = c.version_id join notices n on n.id = v.notice_id order by c.id desc`, []],
    // The newest decision on each delivery. On the shared demo it stops counting after a while, and the hold is back.
    [`select case_id, line_id, action, reason, role, at from decisions where id in (select max(id) from decisions group by case_id, line_id)
      and action <> 'undone' and (?1 = '' or at > datetime('now', '-' || ?1 || ' minutes'))`, [env.DEMO_RESET_MINUTES]],
  ]);
  return {
    cases: cases.map((c) => {
      const of = (v: string) =>
        findings
          .filter((f) => f.case_id === c.id && f.verdict === v)
          .map((f) => ({
            ...lines.find((l) => l.id === f.line_id)!,
            reason: f.reason as string, quote: f.quote as string, ask: v === "check" ? (f.ask as string) : "",
            askedCode: f.ask === ASK_CODE, label: f.label ? { code: f.label as string, how: f.how as string, confirmed: f.confirmed === 1 } : null,
            heldEarlier: v === "hold" && holds.some((h) => h.line_id === f.line_id && h.first < c.id),
            kept: f.kept_from !== null && f.kept_from !== c.id,
            decision: (decisions.find((d) => d.case_id === c.id && d.line_id === f.line_id) ?? null) as { action: "released" | "removed"; reason: string; role: string; at: string } | null,
          }));
      const hold = of("hold"), check = of("check");
      return {
        id: c.id as number, status: c.status as string, title: c.title as string, url: c.url as string, source: c.source as string,
        hazard: c.hazard as string, opened: c.created_at as string,
        hold, check, cleared: of("no_match"), affected: trace([...hold, ...check].filter((l) => l.decision?.action !== "released"), recipes, batches),
        steps: c.steps as number,
        changes: JSON.parse(c.changes ?? "null") as Changes | null,
        earlier: earlier.filter((e) => e.top === c.id) as { id: number; title: string; url: string; read_at: string; steps: number }[],
      };
    }),
    clear: { count: counts.clear as number, latest: clear as { title: string; url: string; source: string }[] },
    waiting: counts.waiting as number,
    sources: sources as { name: string; checked_at: string; ok_at: string | null; failing: number }[],
    deliveries: lines.length, roles: ROLES, reasons: REASONS, resetMinutes: Number(env.DEMO_RESET_MINUTES),
  };
}

/** What each agent and rule did in one case, in order. Loaded only when someone opens the list. */
export const caseSteps = (caseId: number) => q("select key, agent, summary, provider, ms, attempt from trace where case_id = ?1 order by rowid", [caseId]);
