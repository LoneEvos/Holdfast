// When a recall changes or grows: which page replaces which, what changed, and which deliveries that can affect.
// All of it is code, not AI, so the same two texts always give the same answer.
import type { Line } from "./bakery.ts";
import { productText } from "./openfda.ts";
import { inText, shortlist, squash, type decide, type Verdict } from "./rules.ts";

export type Page = {
  version_id: number; notice_id: string; company: string; source: string; body: string;
  case_id: number | null; superseded: number; touched: number;
};

const DAY = 86_400_000;
const LEGAL = new Set("inc llc ltd co corp corporation company limited dba the".split(" "));
const companyKey = (s: string) => s.toLowerCase().replace(/[’‘'.]/g, "").split(/[^a-z0-9]+/).filter((w) => w && !LEGAL.has(w)).join(" ");

/** The day the company announced it, or null when the page does not say. */
export function announced(body: string): number | null {
  const day = body.match(/^Company Announcement Date: ?\n(.+)$/m)?.[1];
  const at = day ? Date.parse(`${day} UTC`) : NaN;
  return Number.isNaN(at) ? null : at;
}

export const reasonOf = (body: string) => body.match(/^(?:Recall Reason Description|Reason:) ?(.+)$/m)?.[1].trim() ?? "";

/** 12 to 14 digits, with or without spaces and dashes. Some pages leave out the leading zero. A phone number is shorter. */
const barcodes = (body: string) => new Set([...body.matchAll(/\d(?:[ -]?\d){11,13}|(?<!\d)\d{11}(?!\d)/g)].map((m) => m[0].replace(/\D/g, "").replace(/^0+/, "")));

const NOT_A_LOT = /^((1-)?\d{3}-)?\d{3}-\d{4}$|^\d{11,}$|^(19|20)\d\d$|^20\d{6}$|^\d{4}20\d\d$|^\d{4}-\d\d-\d\d$|^\d+(g|oz|mg|ml|kg|lbs?|ct)$|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\d+$/i;

/** Codes printed under a "lot", "batch" or "product code" heading, or after those words in a sentence. */
function lots(body: string) {
  const out = new Set<string>();
  const add = (s: string) => {
    for (const w of s.match(/[a-z0-9][a-z0-9-]{3,}/gi) ?? []) if ((w.match(/\d/g) ?? []).length >= 3 && !NOT_A_LOT.test(w)) out.add(squash(w));
  };
  let columns: number[] = [];
  for (const l of body.split("\n")) {
    const cells = l.split(" | ");
    if (cells.length > 1 && !/\d/.test(l)) columns = cells.flatMap((c, i) => (/\b(lot|batch|product codes?)\b/i.test(c) ? [i] : []));
    else if (cells.length > 1) for (const i of columns) add(cells[i] ?? "");
    for (const m of l.matchAll(/\b(?:lots?|batch(?:es)?)\b([^.]*)/gi)) add(m[1]);
  }
  return out;
}

/** A barcode names a product and a lot code names a recall. So when both pages print lot codes, a lot code must be the same. */
export function sharedCode(a: string, b: string): boolean {
  const [la, lb] = [lots(a), lots(b)];
  const [x, y] = la.size && lb.size ? [la, lb] : [barcodes(a), barcodes(b)];
  return [...x].some((c) => y.has(c));
}

/** Two FDA pages about one recall: same company, a shared code, and announced on different days within 90 days. A missed link only means two cases. */
function sameRecall(a: Page, b: Page) {
  const [x, y] = [announced(a.body), announced(b.body)];
  return a.source === "FDA announcement" && b.source === a.source && a.notice_id !== b.notice_id && x !== null && y !== null && x !== y && Math.abs(x - y) <= 90 * DAY
    && companyKey(a.company) !== "" && companyKey(a.company) === companyKey(b.company) && sharedCode(a.body, b.body);
}

/** True when the newer page still prints every code of the older one and shares a word with the same deliveries. Only then is the older page not worth a run. */
const covers = (newer: string, older: string, lines: Line[]) => {
  const [codes, near] = [new Set([...lots(newer), ...barcodes(newer)]), new Set(shortlist(newer, lines))];
  return [...lots(older), ...barcodes(older)].every((c) => codes.has(c)) && shortlist(older, lines).every((l) => near.has(l));
};

/**
 * Where a page stands among the other saved pages. newer: it is already replaced by that one. earlier: it replaces that case.
 * Versions of one page follow the order we read them in. Different pages follow their announcement dates.
 */
export function place<P extends Page>(me: P, others: P[], lines: Line[]): { newer?: P; earlier?: P } {
  const age = (p: P) => (p.notice_id === me.notice_id ? p.version_id - me.version_id : announced(p.body)! - announced(me.body)!);
  // Only the newest text of a page can replace another one, so two pages can never point at each other.
  const newest = (p: P) => !others.some((o) => o.notice_id === p.notice_id && o.version_id > p.version_id);
  const last = (ps: P[]) => ps.sort((a, b) => (announced(a.body) ?? 0) - (announced(b.body) ?? 0) || a.version_id - b.version_id).at(-1);
  const related = others.filter((p) => p.version_id !== me.version_id && (p.notice_id === me.notice_id || sameRecall(me, p)));
  return {
    newer: last(related.filter((p) => age(p) > 0 && newest(p) && (p.notice_id === me.notice_id || covers(p.body, me.body, lines)))),
    earlier: last(related.filter((p) => age(p) < 0 && p.case_id !== null && !p.superseded)),
  };
}

export type Changes = { reason: [string, string] | null; list: { near: string; was: string; now: string }[]; more: number };

const unnumbered = (l: string) => l.replace(/^Product \d+: /, "");

/** Lines that are only in one of the two texts. Order, spacing and product numbers do not count as a change. */
export function compare(before: string, after: string) {
  const rows = (s: string) => new Map(s.split("\n").map((l) => [squash(unnumbered(l)), l.trim()] as const).filter(([k]) => k));
  const [a, b] = [rows(before), rows(after)];
  return { removed: [...a].filter(([k]) => !b.has(k)).map(([, l]) => l), added: [...b].filter(([k]) => !a.has(k)).map(([, l]) => l) };
}

const short = (s: string) => (s.length > 160 ? `${s.slice(0, 160).trimEnd()}…` : s);
const isProduct = (l: string) => /\d/.test(l) && (l.includes(" | ") || /^Product \d+:/.test(l));

/** The difference in short quotes for the page, products first. "near" is the start of a line that is still there but changed. */
export function describe(before: string, after: string): Changes {
  const [x, y] = [reasonOf(before), reasonOf(after)];
  // The reason is shown by itself, and a new date alone says nothing.
  const worth = (l: string) => !/^(Recall Reason Description|Reason:)|^\w+ \d{1,2}, \d{4}$/.test(l);
  const { removed, added } = compare(before, after);
  const [gone, fresh] = [removed.filter(worth), added.filter(worth)];
  const bag = (l: string) => new Set(unnumbered(l).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  // The most alike lines are shown as one changed line, with only the part that differs.
  // ponytail: only the first 40 lines are compared this way, to stay inside the computing limit. The rest show as added or removed.
  const [g, n] = [gone.slice(0, 40).map(bag), fresh.slice(0, 40).map(bag)];
  const alike = g.flatMap((o, i) => n.map((w, j) => ({ i, j, score: [...o].filter((x) => w.has(x)).length / Math.max(o.size, w.size, 1) }))).filter((x) => x.score >= 0.5).sort((a, b) => b.score - a.score);
  const list: Changes["list"] = [];
  const [oldDone, newDone] = [new Set<number>(), new Set<number>()];
  for (const { i, j } of alike) {
    if (oldDone.has(i) || newDone.has(j)) continue;
    oldDone.add(i);
    newDone.add(j);
    const [p, q] = [unnumbered(gone[i]).split(" "), unnumbered(fresh[j]).split(" ")];
    let start = 0, end = 0;
    while (start < Math.min(p.length, q.length) && p[start] === q[start]) start++;
    while (end < Math.min(p.length, q.length) - start && p.at(-1 - end) === q.at(-1 - end)) end++;
    list.push({ near: fresh[j], was: p.slice(start, p.length - end).join(" "), now: q.slice(start, q.length - end).join(" ") });
  }
  fresh.forEach((now, j) => newDone.has(j) || list.push({ near: "", was: "", now }));
  gone.forEach((was, i) => oldDone.has(i) || list.push({ near: "", was, now: "" }));
  const everywhere = bag(after);
  // A line that is gone, but whose words are all still in the notice, only moved. It is quoted last.
  const weight = (c: Changes["list"][number]) => (!c.now && [...bag(c.was)].every((w) => everywhere.has(w)) ? 0 : isProduct(c.near || c.now || c.was) ? 2 : 1);
  const first = [...list].sort((a, b) => weight(b) - weight(a));
  const some = (n: number, kind: (c: Changes["list"][number]) => boolean) => first.filter(kind).slice(0, n);
  const shown = [...some(3, (c) => !c.near && c.now !== ""), ...some(2, (c) => !c.now), ...some(2, (c) => c.near !== "" && c.now !== "")];
  return {
    reason: squash(x) !== squash(y) ? [short(x), short(y)] : null,
    list: shown.map((c) => ({ near: c.near.slice(0, 60), was: short(c.was), now: short(c.now) })),
    more: list.length - shown.length,
  };
}

/** What the changed lines can affect: the deliveries they share a word or a code with, and whether they touch codes or dates at all. */
export function reach(noticeId: string, before: string, after: string, lines: Line[]) {
  const { removed, added } = compare(before, after);
  const changed = [...removed, ...added].join("\n");
  const near = new Set(shortlist(productText(noticeId, changed), lines));
  return {
    touched: lines.filter((l) => near.has(l) || l.code?.split("\n").some((c) => inText(c, changed))).map((l) => l.id),
    codes: /\d|\b(lots?|batch|codes?|all)\b/i.test(productText(noticeId, changed)),
  };
}

/**
 * Sorts deliveries for a reopened case. again: ask the agents. keep: the change cannot affect it, so its earlier result stands.
 * drop: it was on hold or being checked, and nothing in the new text names it now, so a person decides.
 */
export function plan(lines: Line[], earlier: Map<string, Verdict>, found: Line[], changed: (l: Line) => boolean) {
  const again: Line[] = [], keep: Line[] = [], drop: Line[] = [];
  for (const l of lines) {
    const before = earlier.get(l.id);
    if (before && !changed(l)) keep.push(l);
    else if (found.includes(l)) again.push(l); // also when it was never checked before
    else if (before && before !== "no_match") drop.push(l);
  }
  return { again, keep, drop };
}

export const RELEASE = "The notice changed and may no longer cover this. A person should decide whether to release it";

/** Only a person releases a hold. "No match" on something held or being checked becomes a question, and doubt leaves a hold in place. */
export function keepHold(now: ReturnType<typeof decide>, before: Verdict | undefined): ReturnType<typeof decide> {
  if (now.verdict === "no_match" && before && before !== "no_match") return { verdict: "check", ask: RELEASE };
  if (now.verdict === "check" && before === "hold") return { verdict: "hold", ask: now.ask };
  return now;
}
