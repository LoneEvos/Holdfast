// Notice text and AI answers are only ever added as text, never as HTML.
export const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k in e ? (e[k] = v) : e.setAttribute(k, v);
  e.append(...kids.flat().filter((k) => k || k === 0));
  return e;
};

/** One of the Phosphor icons in icons.svg. Always next to words, so it is hidden from screen readers. */
export const icon = (name) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  use.setAttribute("href", `/icons.svg#${name}`);
  svg.setAttribute("aria-hidden", "true");
  svg.append(use);
  return svg;
};

export const post = async (path, body) => {
  const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {
    throw new Error("No connection. Nothing was changed. Try again.");
  });
  const answer = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(answer.error ?? "Something went wrong. Nothing was changed. Try again.");
  return answer;
};

export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const day = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", timeZone: "UTC" });
export const date = (iso) => day.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));
export const ago = (utc) => {
  const minutes = Math.round((Date.now() - Date.parse(`${utc.replace(" ", "T")}Z`)) / 60_000);
  if (minutes < 1) return "just now";
  const [n, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 2880 ? [Math.round(minutes / 60), "hour"] : [Math.round(minutes / 1440), "day"];
  return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(-n, unit);
};

const VERDICT = { hold: ["hand-palm", "Hold"], check: ["warning", "Check"], no_match: ["", "No match found"], released: ["", "Released by a person"], removed: ["", "Taken out by a person"], decided: ["", "Decided by a person"] };
/** There is no green one on purpose: the app never says that food is safe. */
export const tag = (verdict) => el("span", { className: `tag ${verdict}` }, VERDICT[verdict][0] && icon(VERDICT[verdict][0]), VERDICT[verdict][1]);

const AGENT = { Judge: "First opinion", Challenger: "Second opinion", Matcher: "Finds deliveries", Reader: "Reads the notice", Rules: "Decides by fixed rules", Comparer: "Compares with the earlier notice", Watcher: "Watches the sources", Person: "A person", Failure: "Something failed", Staff: "Staff" };
/** What each agent and rule did, in order. */
export const step = (s) =>
  el("li", { className: s.agent === "Failure" ? "failed" : s.agent === "Person" ? "person" : "" },
    el("b", {}, s.agent), " ", el("small", {}, AGENT[s.agent] ?? ""),
    el("span", {}, s.summary.replace(/: no_match\b/, ": no match")),
    el("small", { className: "by" }, s.agent === "Failure" ? "" : s.provider === "code" ? "Fixed rules, no AI" : s.provider === "person" ? "" : `${s.provider}, ${(s.ms / 1000).toFixed(1)} s`, s.attempt > 1 && `, try ${s.attempt}`));

/** Words from the notice, exactly as printed. Rows of a table keep their cells. What also stands on the delivery is marked. */
export function quote(text, line) {
  const codes = [line.code, ...(line.label?.code.split("\n") ?? [])].filter(Boolean);
  const words = `${line.brand} ${line.name}`.split(/[^\p{L}\p{N}'’]+/u).filter((w) => w.length > 2);
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/['’]/g, "['’]");
  const any = `(?:${[line.size, ...words].map(escape).join("|")})`;
  const find = new RegExp(`(${[...codes.map(escape), `${any}(?:[ ,]+${any})*`].join("|")})`, "giu"); // neighbours become one mark
  const marked = (part) => part.split(find).map((s, i) => (i % 2 ? el("mark", { className: codes.some((c) => c.toLowerCase() === s.toLowerCase()) ? "code" : "" }, s) : s));
  const cells = text.split("|").map((s) => s.trim()).filter(Boolean);
  return el("blockquote", { className: cells.length > 1 ? "cells" : "" }, ...(cells.length > 1 ? cells.map((c) => el("span", {}, ...marked(c))) : marked(text)));
}
