// Measures the whole app on real recalls. Nothing here decides a verdict: every rule comes from lib/.
//   node --env-file=.env.local measure/run.ts dev                 development set
//   node --env-file=.env.local measure/run.ts reading             how well the Reader lists products and codes
//   node --env-file=.env.local measure/run.ts heldout --final     once only, for the final number
//   node measure/run.ts dev --baseline                            two matchers without AI, no key needed
// --label=<name> keeps runs apart (default "run1"). Start the same command again to continue a run that stopped.
// --reads=<name> reuses the notices that an earlier run already read, to compare changes in the matching only. Development set only.
// --gemini-only never falls back to Groq, whose small daily allowance the live site needs.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { challenge, judge, read, type Opinion } from "../lib/agents.ts";
import type { Line } from "../lib/bakery.ts";
import { productText } from "../lib/openfda.ts";
import { candidates, parts, settle, shortlist, verifyFacts, type Facts, type Product, type Verdict } from "../lib/rules.ts";

type Notice = { source: string; id: string; title: string; company: string; body: string };
type Case = { id: string; kind: string; tags: string[]; notice: string; line: { brand: string; name: string; size: string; code?: string }; expected: Verdict; why: string };
type CaseSet = { notices: Record<string, Notice>; cases: Case[] };
type Label = { notice: string; usedIn: string | null; title: string; body: string; accepted?: string[]; products: { brand: string; name: string; also?: string[]; size: string; codes: string[]; ranges: string[] }[] };
type Read = { facts: Facts; provider: string; ms: number };
type Result = { verdict: Verdict | "unread"; step: string; judge?: Opinion; challenger?: Opinion; code?: string; providers: string[]; ms: number; error?: string };
type Saved = { readsFrom?: string; set: string; label: string; started: string; code: string; data: string; requests: Record<string, number>; reads: Record<string, Read>; unread: Record<string, string>; cases: Record<string, Result> };

const here = new URL("./", import.meta.url);
const [set = "", ...flags] = process.argv.slice(2);
const label = flags.find((f) => f.startsWith("--label="))?.slice(8) ?? "run1";
const final = flags.includes("--final");
const readsFrom = flags.find((f) => f.startsWith("--reads="))?.slice(8);
if (flags.includes("--gemini-only")) delete process.env.GROQ_API_KEY;
const stop = (why: string): never => {
  console.error(why);
  process.exit(1);
};
if (!["dev", "heldout", "reading"].includes(set) || !/^[\w-]+$/.test(label)) stop("Use: measure/run.ts dev | heldout | reading [--baseline] [--label=name] [--gemini-only] [--final]");
const load = <T>(name: string) => JSON.parse(readFileSync(new URL(name, here), "utf8")) as T;

// --- Asking the AI, at a pace the free limits allow -------------------------------------------------------------

const PER_MINUTE = 12; // for the models that write text. The deciding model waits by itself when it is asked to
const sent: number[] = [];
const requests: Record<string, number> = {}; // every request that left this computer, also refused ones and second tries
const realFetch = globalThis.fetch;
globalThis.fetch = async (...args) => {
  if (!String(args[0]).endsWith("/decisions")) sent.push(Date.now());
  let status: string | number = "no answer";
  try {
    const r = await realFetch(...args);
    status = r.status;
    return r;
  } finally {
    const key = `${new URL(String(args[0])).hostname}${String(args[0]).endsWith("/decisions") ? "/decisions" : ""} ${status}`;
    requests[key] = (requests[key] ?? 0) + 1;
  }
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// Waits before a call, not inside it, so waiting never counts as answer time.
async function turn() {
  while (sent.filter((t) => t > Date.now() - 60_000).length >= PER_MINUTE) await sleep(500);
}

/** No provider could answer because of a limit, a refused key or this computer being offline. That says nothing about the app, so it is never scored. */
class NoAnswer extends Error {}

/** The same tries as a workflow step: three more after 10, 20 and 30 seconds. */
async function step<T>(call: () => Promise<T>): Promise<T> {
  for (let tries = 0; ; tries++) {
    await turn();
    try {
      return await call();
    } catch (e) {
      const why = (e as Error).message;
      if (/free limit|answered 40[013]|No AI key|fetch failed/.test(why)) throw new NoAnswer(why);
      if (tries === 3) throw e;
      await sleep(10_000 * (tries + 1));
    }
  }
}

// --- Results are saved after every answer ------------------------------------------------------------------------

const file = (l: string) => new URL(`results/${set}-${l}.json`, here);
const hash = (paths: string[]) => createHash("sha256").update(paths.map((p) => readFileSync(new URL(p, here), "utf8")).join("\0")).digest("hex").slice(0, 12);

function open(): Saved {
  const code = hash(["../lib/ai.ts", "../lib/agents.ts", "../lib/rules.ts", "../lib/openfda.ts"]);
  const data = hash([`${set}.json`]);
  mkdirSync(new URL("results/", here), { recursive: true });
  if (set === "heldout") {
    const other = readdirSync(new URL("results/", here)).find((f) => /^heldout-.*\.json$/.test(f) && f !== `heldout-${label}.json`);
    if (other) stop(`The held-out set was already used: measure/results/${other}. A second run would no longer be an honest number.`);
  }
  if (!existsSync(file(label))) {
    const fresh: Saved = { set, label, started: new Date().toISOString(), code, data, requests: {}, reads: {}, unread: {}, cases: {} };
    if (!readsFrom) return fresh;
    if (set !== "dev") stop("--reads is for the development set only");
    const from = JSON.parse(readFileSync(file(readsFrom), "utf8")) as Saved;
    if (from.data !== data) stop(`The test set changed since run "${readsFrom}"`);
    // Today's checks run again on the saved answers, so a change there counts too.
    for (const [k, r] of Object.entries(from.reads)) fresh.reads[k] = { ...r, facts: verifyFacts({ hazard: r.facts.hazard, products: r.facts.products.map((p) => ({ ...p, codes: p.codes ?? ["(could not be read)"] })) }, load<CaseSet>("dev.json").notices[k].body) };
    return { ...fresh, readsFrom };
  }
  const old = JSON.parse(readFileSync(file(label), "utf8")) as Saved;
  if (old.code !== code || old.data !== data) stop(`The app or the test set changed since run "${label}" started. Use another --label, so one result never mixes two versions.`);
  return old;
}
function save(s: Saved) {
  for (const [k, n] of Object.entries(requests)) {
    s.requests[k] = (s.requests[k] ?? 0) + n;
    delete requests[k];
  }
  writeFileSync(new URL(`results/${set}-${label}.tmp`, here), JSON.stringify(s, null, 1));
  renameSync(new URL(`results/${set}-${label}.tmp`, here), file(label));
}

/** Reads a notice once per run. Null when the app would mark the case as failed. */
async function readOnce(s: Saved, key: string, body: string): Promise<Read | null> {
  if (!s.reads[key] && !s.unread[key]) {
    try {
      s.reads[key] = await step(async () => {
        const a = await read(body);
        if (!a.data.products.length) throw new Error("No product could be confirmed in the notice");
        return { facts: a.data, provider: a.provider, ms: a.ms };
      });
    } catch (e) {
      if (e instanceof NoAnswer) throw e;
      s.unread[key] = (e as Error).message;
    }
    save(s);
  }
  return s.reads[key] ?? null;
}

/** How many AI requests are still needed when every call works the first time. A long notice is read in parts. */
const toRead = (s: Saved, keys: string[], body: (key: string) => string) => [...new Set(keys)].filter((k) => !s.reads[k] && !s.unread[k]).reduce((n, k) => n + parts(body(k)).length, 0);
const estimate = (reading: number, deliveries: number) =>
  console.log(`About ${reading + 2 * deliveries} AI requests still to make if every call works the first time (${reading} to read notices, ${2 * deliveries} for ${deliveries} deliveries), about ${Math.ceil((reading + 2 * deliveries) / PER_MINUTE)} minutes.`);
const made = (s: Saved) => `AI requests made: ${Object.values(s.requests).reduce((a, b) => a + b, 0)} (${Object.entries(s.requests).map(([k, n]) => `${k}: ${n}`).join(", ") || "none"})`;

/** The app's own rules turn two opinions and a code into a verdict. The only place to change when they get a new name. */
function rules(first: Opinion, second: Opinion, line: Line, products: Product[], body: string): { verdict: Verdict; code: string } {
  const { verdict, code } = settle(first.decision, second.decision, line, null, products, body);
  return { verdict, code };
}

const asLine = (c: Case): Line => ({ id: c.id, item: c.id, supplier: "", received: "", cost: 0, ...c.line });
const passes = (c: Case, n: Notice) => shortlist(productText(n.id, n.body), [asLine(c)]).length > 0;

/** One delivery through the app's steps, in the order of lib/watch.ts and workflows/recall.ts. */
async function check(s: Saved, c: Case, n: Notice): Promise<Result> {
  const line = asLine(c);
  const providers: string[] = [];
  if (!passes(c, n)) return { verdict: "no_match", step: "word test on the notice", providers, ms: 0 };
  const r = await readOnce(s, c.notice, n.body);
  if (!r) return { verdict: "unread", step: "reading", error: s.unread[c.notice], providers, ms: 0 };
  const { facts } = r;
  if (!candidates(facts, productText(n.id, n.body), [line]).length) return { verdict: "no_match", step: "word test on the Reader's list", providers, ms: 0 };
  // From here on the same as checkLine in workflows/recall.ts: a failed call becomes "check".
  let first: Opinion = { decision: "check", reason: "The AI could not be reached, so a person should look" };
  let second = first;
  let ms = 0;
  let error: string | undefined;
  try {
    const a = await step(() => judge(facts, line));
    first = a.data;
    providers.push(a.provider);
    ms += a.ms;
    const b = await step(() => challenge(facts, line, first, n.body));
    second = b.data;
    providers.push(b.provider);
    ms += b.ms;
  } catch (e) {
    if (e instanceof NoAnswer) throw e;
    second = { ...second, decision: "check" };
    error = (e as Error).message;
  }
  return { ...rules(first, second, line, facts.products, n.body), step: "agents", judge: first, challenger: second, providers, ms, error };
}

// --- Two matchers without AI ---------------------------------------------------------------------------------------

const long = (s: string) => [...new Set(s.toLowerCase().replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 3))];
/** The matcher from the first tests (setB.mjs), word for word: one brand word and one other product word in the notice. */
function keywords(c: Case, n: Notice) {
  const text = new Set(long(productText(n.id, n.body)));
  const brand = long(c.line.brand);
  return brand.some((w) => text.has(w)) && long(c.line.name).filter((w) => !brand.includes(w)).some((w) => text.has(w));
}
const plain = (c: Case, n: Notice): Verdict => (keywords(c, n) ? "hold" : "no_match");
function withCode(c: Case, n: Notice): Verdict {
  if (!keywords(c, n)) return "no_match";
  if (!c.line.code) return "check";
  return n.body.includes(c.line.code) ? "hold" : "no_match";
}

// --- Report --------------------------------------------------------------------------------------------------------

function report(name: string, cases: Case[], got: (c: Case) => string, why: (c: Case) => string = () => "") {
  const n = (f: (c: Case) => boolean) => cases.filter(f).length;
  const wrong = cases.filter((c) => got(c) !== c.expected);
  const sent = (e: Verdict) => n((c) => got(c) === "check" && c.expected === e);
  console.log(`\n=== ${name}`);
  console.log(`missed recalls (should be hold or check, got no_match)  ${n((c) => c.expected !== "no_match" && got(c) === "no_match")} of ${n((c) => c.expected !== "no_match")}`);
  console.log(`false holds (should be no_match, got hold)              ${n((c) => c.expected === "no_match" && got(c) === "hold")} of ${n((c) => c.expected === "no_match")}`);
  console.log(`held although only a check was justified                ${n((c) => c.expected === "check" && got(c) === "hold")} of ${n((c) => c.expected === "check")}`);
  console.log(`sent to a person                                        ${n((c) => got(c) === "check")} (should be: check ${sent("check")}, hold ${sent("hold")}, no_match ${sent("no_match")})`);
  if (n((c) => got(c) === "unread")) console.log(`notice could not be read, so the app gives no answer    ${n((c) => got(c) === "unread")}`);
  console.log(`exactly right                                           ${cases.length - wrong.length}`);
  console.log(`total                                                   ${cases.length}`);
  if (wrong.length) console.log("\nWrong:");
  for (const c of wrong) {
    console.log(`  ${c.id} [${c.kind}${c.tags.length ? `; ${c.tags.join(", ")}` : ""}] ${[c.line.brand, c.line.name, c.line.size, c.line.code].filter(Boolean).join(" / ")}`);
    console.log(`      should be ${c.expected}, got ${got(c)}. ${why(c)}\n      label: ${c.why}`);
  }
  const group = (title: string, keys: (c: Case) => string[]) => {
    console.log(`\nExactly right per ${title}:`);
    for (const k of [...new Set(cases.flatMap(keys))].sort()) console.log(`  ${k.padEnd(28)} ${n((c) => keys(c).includes(k) && got(c) === c.expected)} of ${n((c) => keys(c).includes(k))}`);
  };
  group("kind", (c) => [c.kind]);
  group("tag", (c) => c.tags);
}
const tally = (names: string[]) => [...new Set(names)].map((p) => `${p} ${names.filter((x) => x === p).length}`).join(", ") || "none";

// --- Reading test ----------------------------------------------------------------------------------------------------

const tokens = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f'’‘®™]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
/** Whole words only, so lot 180 is not "found" inside 26180. */
const holds = (long: string, short: string) => ` ${tokens(long)} `.includes(` ${tokens(short)} `);

function compare(l: Label, facts: Facts) {
  const nameOf = (p: Product) => new Set(tokens(`${p.brand} ${p.product} ${p.size}`).split(" "));
  // How much of the labelled name the Reader gave. The size and the codes only decide between products with the same name.
  const pairs = l.products.flatMap((want, i) =>
    facts.products.map((p, j) => {
      const have = nameOf(p);
      const names = [want.name, ...(want.also ?? [])].map((n) => tokens(n).split(" "));
      const share = Math.max(...names.map((words) => words.filter((w) => have.has(w)).length / words.length));
      const size = tokens(want.size) && holds(`${p.product} ${p.size}`, want.size) ? 1 : 0;
      const extraWords = [...have].filter((w) => !names.flat().includes(w)).length;
      const codes = want.codes.filter((c) => (p.codes ?? []).some((x) => holds(x, c))).length / Math.max(1, want.codes.length);
      return { i, j, share, rank: share * 10 + size * 3 + codes - extraWords / 100 };
    }),
  );
  const found = new Map<number, number>();
  for (const p of pairs.filter((p) => p.share >= 0.75).sort((a, b) => b.rank - a.rank)) if (!found.has(p.i) && ![...found.values()].includes(p.j)) found.set(p.i, p.j);
  const extra = facts.products.filter((_, j) => ![...found.values()].includes(j));
  const repeats = extra.filter((p) => pairs.some((x) => facts.products[x.j] === p && x.share >= 0.75)).length;
  const given = [...new Set(facts.products.flatMap((p) => p.codes ?? []))];
  const codes = [...new Set(l.products.flatMap((p) => p.codes))];
  const ranges = [...new Set(l.products.flatMap((p) => p.ranges))];
  const all = [...codes, ...ranges, ...(l.accepted ?? [])];
  return {
    products: l.products.length, found: found.size, missed: l.products.filter((_, i) => !found.has(i)).map((p) => `${p.brand} ${p.name} ${p.size}`.trim()),
    extra: extra.map((p) => `${p.brand} ${p.product} ${p.size}`.trim()), repeats,
    codes: codes.length, codesMissed: codes.filter((c) => !given.some((g) => holds(g, c))),
    ranges: ranges.length, rangesMissed: ranges.filter((c) => !given.some((g) => holds(g, c))),
    // read() has already dropped everything that is not in the text, so these stand in the notice but are no code of a recalled product.
    invented: given.filter((g) => !all.some((c) => holds(g, c) || holds(c, g))),
    unsure: facts.products.filter((p) => p.codes === null).length,
  };
}

function readingReport(labels: Label[], s: Saved) {
  const sum = { products: 0, found: 0, extra: 0, repeats: 0, codes: 0, codesMissed: 0, ranges: 0, rangesMissed: 0, invented: 0 };
  for (const l of labels) {
    const r = s.reads[l.notice];
    // A notice the Reader gave up on counts as everything missed.
    const c = compare(l, r?.facts ?? { hazard: "", products: [] });
    console.log(`\n${l.notice}${l.usedIn ? ` (also in ${l.usedIn})` : ""}${r ? ` ${r.provider} ${r.ms} ms` : ` NOT READ: ${s.unread[l.notice]}`}`);
    console.log(`  products ${c.found} of ${c.products} found, ${c.extra.length} extra (${c.repeats} repeat a listed product) | codes ${c.codes - c.codesMissed.length} of ${c.codes} found | ranges ${c.ranges - c.rangesMissed.length} of ${c.ranges} kept whole | invented ${c.invented.length}${c.unsure ? ` | ${c.unsure} product(s) with unreadable codes` : ""}`);
    for (const [what, list] of [["missed product", c.missed], ["extra product", c.extra], ["missed code", c.codesMissed], ["missed or split range", c.rangesMissed], ["invented code", c.invented]] as const) if (list.length) console.log(`    ${what}: ${list.join(" | ")}`);
    for (const k of ["products", "found", "repeats", "codes", "ranges"] as const) sum[k] += c[k];
    for (const k of ["extra", "codesMissed", "rangesMissed", "invented"] as const) sum[k] += c[k].length;
  }
  console.log(`\n=== Reading, ${labels.length} notices`);
  console.log(`products  found ${sum.found} of ${sum.products}, missed ${sum.products - sum.found}, extra ${sum.extra} (${sum.repeats} of them repeat a listed product)`);
  console.log(`codes     found ${sum.codes - sum.codesMissed} of ${sum.codes}, missed ${sum.codesMissed}, invented ${sum.invented}`);
  console.log(`ranges    kept whole ${sum.ranges - sum.rangesMissed} of ${sum.ranges}`);
  console.log(`answers   ${tally(Object.values(s.reads).map((r) => r.provider))}\n${made(s)}`);
}

// --- Run -----------------------------------------------------------------------------------------------------------

const baselines = ({ notices, cases }: CaseSet) => {
  report("Baseline A: a brand word and a product word match -> hold", cases, (c) => plain(c, notices[c.notice]));
  report("Baseline B: the same, and the code must be printed in the notice; no code -> check", cases, (c) => withCode(c, notices[c.notice]));
};

if (flags.includes("--baseline")) {
  if (set === "reading") stop("The baselines need dev or heldout");
  baselines(load<CaseSet>(`${set}.json`));
  process.exit(0);
}
if (set === "heldout" && !final) stop("The held-out set is for the final number and can be used once. Add --final when the app will not change any more.");
if (!process.env.GEMINI_API_KEY && !process.env.GROQ_API_KEY) stop("No AI key is set. Start with node --env-file=.env.local");

const s = open();
try {
  if (set === "reading") {
    const all = load<Label[]>("reading.json");
    // Tuning the Reader on held-out notices would spoil the held-out number.
    const labels = all.filter((l) => final || l.usedIn !== "heldout");
    if (labels.length < all.length) console.log(`${all.length - labels.length} notices belong to the held-out set and are left out. Add --final to include them.`);
    estimate(toRead(s, labels.map((l) => l.notice), (k) => labels.find((l) => l.notice === k)!.body), 0);
    for (const l of labels) {
      await readOnce(s, l.notice, l.body);
      console.log(`${l.notice.slice(0, 70)}: ${s.reads[l.notice]?.facts.products.length ?? "not read"}`);
    }
    readingReport(labels, s);
  } else {
    const data = load<CaseSet>(`${set}.json`);
    // Notice by notice, so each is read once and its cases follow.
    const order = [...data.cases].sort((a, b) => a.notice.localeCompare(b.notice) || a.id.localeCompare(b.id));
    const left = order.filter((c) => !s.cases[c.id] && passes(c, data.notices[c.notice]));
    estimate(toRead(s, left.map((c) => c.notice), (k) => data.notices[k].body), left.length);
    for (const [i, c] of order.entries()) {
      if (s.cases[c.id]) continue;
      s.cases[c.id] = await check(s, c, data.notices[c.notice]);
      save(s);
      console.log(`${i + 1}/${order.length} ${c.id} ${s.cases[c.id].verdict}${s.cases[c.id].verdict === c.expected ? "" : `  <- should be ${c.expected}`}`);
    }
    const why = (c: Case) => {
      const r = s.cases[c.id];
      return r.judge ? `Judge ${r.judge.decision}: ${r.judge.reason} | Challenger ${r.challenger?.decision}: ${r.challenger?.reason} | code ${r.code}${r.error ? ` | ${r.error}` : ""}` : `Decided by the ${r.step}. ${r.error ?? ""}`;
    };
    if (s.readsFrom) console.log(`\nThe notices were not read again: this run uses the readings of run "${s.readsFrom}".`);
    report(`The app on ${set}, run ${label}`, data.cases, (c) => s.cases[c.id].verdict, why);
    const calls = [...Object.values(s.reads).map((r) => r.provider), ...Object.values(s.cases).flatMap((r) => r.providers)];
    console.log(`\nAnswers per provider: ${tally(calls)}\n${made(s)}`);
    console.log(`Decided without the Judge: ${data.cases.filter((c) => s.cases[c.id].step !== "agents").length}. Products per notice: ${Object.entries(s.reads).map(([k, r]) => `${k.slice(0, 24)} ${r.facts.products.length}`).join(", ")}`);
    baselines(data);
  }
} catch (e) {
  save(s);
  if (!(e instanceof NoAnswer)) throw e;
  stop(`\nStopped, nothing was scored for the open question: ${e.message}\n${Object.keys(s.cases).length} cases and ${Object.keys(s.reads).length} notices are saved in measure/results/${set}-${label}.json. ${made(s)}. Start the same command again to continue.`);
}
