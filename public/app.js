import { ago, count, date, el, icon, post, quote, step, tag } from "./dom.js";
import { codeForm, given } from "./label.js";
import { free, picture } from "./shelf.js";
import { testPage } from "./test.js";

const main = document.getElementById("main");
const hero = document.getElementById("hero");
const offline = document.getElementById("offline");
const dialog = document.getElementById("dialog");

const name = (l) => `${l.brand} ${l.name}`;
const open = (l) => !l.decision;
const link = (href, text, className = "") => el("a", { href, className }, text);
const outside = (href, text) => el("a", { href, target: "_blank", rel: "noreferrer", className: "out" }, text, icon("arrow-square-out"), el("span", { className: "sr" }, " (opens in a new tab)"));
const section = (title, ...kids) => el("section", {}, el("h2", {}, title), ...kids);
/** The blue band on top of every screen. */
const band = (title, ...kids) => hero.replaceChildren(el("h1", { tabIndex: -1 }, ...[title].flat()), ...kids.filter(Boolean));

// --- What a person decides -----------------------------------------------------------------------------------------

const DID = { released: "Released", removed: "Taken out of the kitchen" };

/** Opens the one place where a hold can end. */
function askPerson(c, l) {
  const { reasons, roles, resetMinutes } = state.data;
  const pick = (type, value, text) => el("label", { className: "pick" }, el("input", { type: "radio", name: type, value, required: true }), text);
  const go = el("button", { type: "submit", className: "button" }, "Save this decision");
  const status = el("p", { role: "status", className: "status" });
  const form = el("form", {},
    el("h2", { id: "dialog-title" }, `What happens to ${name(l)}?`),
    el("p", {}, `${c.hazard.replace(/\.$/, "")}. No agent can end this hold. Only a person can.`),
    el("fieldset", {}, el("legend", {}, "Release it"), ...reasons.released.map((r) => pick("why", `released|${r}`, r))),
    el("fieldset", {}, el("legend", {}, "Take it out of the kitchen"), ...reasons.removed.map((r) => pick("why", `removed|${r}`, r))),
    el("label", { className: "field" }, "Who decides", el("select", { name: "role", required: true }, el("option", { value: "" }, "Choose"), ...roles.map((r) => el("option", {}, r)))),
    resetMinutes > 0 && el("p", { className: "note" }, `Everyone who tries this demo shares one café, so the hold comes back after ${resetMinutes} minutes.`),
    status,
    el("div", { className: "row" }, go, el("button", { type: "button", className: "button plain", onclick: () => dialog.close() }, "Keep it on hold")));
  form.addEventListener("change", () => {
    const action = new FormData(form).get("why")?.split("|")[0];
    if (action) go.textContent = action === "released" ? "Release this delivery" : "Record that it is gone";
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const answers = new FormData(form);
    const [action, reason] = answers.get("why").split("|");
    go.disabled = true;
    status.textContent = "Saving…";
    try {
      await post(`/api/cases/${c.id}/lines/${l.id}/decision`, { action, reason, role: answers.get("role") });
      dialog.close();
      await load();
    } catch (error) {
      status.textContent = error.message;
      go.disabled = false;
    }
  });
  dialog.replaceChildren(form);
  dialog.showModal();
}
// A click on the dark area around the window closes it, like Esc does.
dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());

const decided = (c, l) => {
  const undo = el("button", { type: "button", className: "button plain" }, icon("arrow-counter-clockwise"), "Put back on hold");
  undo.addEventListener("click", async () => {
    undo.disabled = true;
    try {
      await post(`/api/cases/${c.id}/lines/${l.id}/decision`, { action: "undone", reason: state.data.reasons.undone[0], role: l.decision.role });
      await load();
    } catch (e) {
      undo.replaceWith(el("p", { role: "status", className: "status" }, e.message));
    }
  });
  return el("div", { className: "decided" }, el("p", {}, el("b", {}, `${DID[l.decision.action]} by the ${l.decision.role.toLowerCase()}, ${ago(l.decision.at)}. `), `${l.decision.reason}.`), undo);
};

// --- Home ----------------------------------------------------------------------------------------------------------

const STAMP = { hold: ["hand-palm", "Hold", "Do not use"], check: ["warning", "Check", "Do not use yet"], released: ["check", "Released", "By a person"], removed: ["x", "Taken out", "By a person"] };

/** The food on the shelf behind the strips, and its ticket on the shelf edge. The strips part when a person ends the hold. */
const ticket = (c, l, verdict) => {
  const [sign, word, order] = STAMP[l.decision?.action ?? verdict];
  return el("article", { className: `ticket ${open(l) ? verdict : "over"}` }, picture(`home ${c.id}`, l, open(l)),
    el("p", { className: "stamp" }, icon(sign), word, el("small", {}, order)),
    el("h2", {}, name(l)),
    el("dl", {}, el("dt", {}, "Size"), el("dd", {}, l.size), el("dt", {}, "Received"), el("dd", {}, date(l.received)), el("dt", {}, "Code"), el("dd", { className: "mono" }, l.label?.code ?? l.code ?? "Not known")),
    el("p", { className: "why" }, `${c.hazard.replace(/\.$/, "")}.`, l.heldEarlier && " Also held by another recall."),
    open(l) && l.askedCode && verdict === "check" ? link("/label", "Check this label", "button") : link(`/recall/${c.id}`, "See the proof", "button plain"));
};

/** Every dish that contains a held delivery, with the batches made since it arrived. */
function dishes(cases) {
  const rows = new Map();
  for (const c of cases) for (const d of c.affected.dishes) {
    const row = rows.get(d.id) ?? { name: d.name, because: new Set(), batches: new Map(), hold: false };
    for (const l of [...c.hold, ...c.check].filter((l) => l.decision?.action !== "released")) row.because.add(name(l));
    for (const b of c.affected.batches) if (b.recipe === d.id) row.batches.set(b.id, b);
    row.hold ||= c.hold.some((l) => l.decision?.action !== "released");
    rows.set(d.id, row);
  }
  return [...rows.values()].sort((a, b) => b.hold - a.hold || b.batches.size - a.batches.size);
}
const batch = (b) => el("li", {}, el("span", { className: "mono" }, b.id), ` ${count(b.portions, "portion")}, made ${date(b.made)}`);

const source = (s) =>
  el("li", {}, el("b", {}, s.name), el("span", {}, s.failing
    ? `Could not be read ${ago(s.checked_at)}. ${s.ok_at ? `Showing what we had ${ago(s.ok_at)}.` : "No data yet."}`
    : `Read ${ago(s.ok_at)}`));

const STATUS = { new: "Waiting for its turn", open: "Being checked now", done: "", failed: "Stopped before it finished. A person should read this notice" };

function home(d) {
  const all = ["hold", "check"].flatMap((v) => d.cases.flatMap((c) => c[v].map((l) => [c, l, v]))).sort((a, b) => !open(a[1]) - !open(b[1])); // what still needs care comes first
  const live = all.filter(([, l]) => open(l));
  const ids = (v) => new Set(live.filter((x) => x[2] === v).map(([, l]) => l.id)).size;
  const [held, check] = [ids("hold"), ids("check")];
  const label = live.find(([, l, v]) => v === "check" && l.askedCode);
  const title = [held ? `${count(held, "delivery is", "deliveries are")} on hold.` : "Nothing is on hold.", check > 0 && `${count(check, "more needs", "more need")} a check.`].filter(Boolean).flatMap((s, i) => [i > 0 && " ", el("span", {}, s)]); // each sentence stays in one piece on a phone
  band(title,
    el("p", {}, "Holdfast reads new food recalls, finds them in the café’s deliveries, and holds the stock until a person decides."),
    label && link("/label", `Check the ${label[1].brand} label`, "button light"));
  const menu = dishes(d.cases);
  const done = all.filter(([, l]) => !open(l));
  return [
    all.length > 0 // a decided delivery stays on the shelf, so everyone sees what happened to it
      ? el("div", { className: "tickets" }, ...all.map((x) => ticket(...x)), ...Array.from({ length: (4 - (all.length % 4)) % 4 }, free))
      : el("div", { className: "tickets" }, el("p", { className: "ticket none" }, `No match found in the records supplied, for ${count(d.clear.count, "recall")} checked so far.`)),
    menu.length > 0 && section("Take these off the menu",
      el("p", { className: "lede" }, "Every dish that contains one of these deliveries, also through a dip or a dough, and the batches made since it arrived."),
      el("ul", { className: "menu" }, ...menu.map((m) =>
        el("li", {}, el("div", {}, el("h3", {}, m.name), el("p", {}, `Contains ${[...m.because].join(" and ")}`)),
          m.batches.size ? el("ul", { className: "batches" }, ...[...m.batches.values()].map(batch)) : el("p", { className: "quiet" }, "No batch made since then"),
          tag(m.hold ? "hold" : "check"))))),
    done.length > 0 && section("Decided by a person", el("ul", { className: "plainlist" }, ...done.map(([c, l]) => el("li", {}, el("h3", {}, link(`/recall/${c.id}`, name(l))), decided(c, l))))),
    section("Recalls that name something here", el("ul", { className: "recalls" }, ...d.cases.map((c) =>
      el("li", {}, el("div", {}, link(`/recall/${c.id}`, c.title), el("p", {}, `${c.source}, opened ${date(c.opened)}. ${STATUS[c.status]}`, c.earlier.length > 0 && "Opened again because the notice changed.")),
        el("p", { className: "tags" }, c.hold.some(open) && tag("hold"), c.check.some(open) && tag("check"), [...c.hold, ...c.check].some((l) => l.decision) && tag("decided"), !c.hold.length && !c.check.length && c.status === "done" && tag("no_match")))))),
    section("What was checked",
      el("p", { className: "lede" }, `${d.clear.count} recalls were compared with ${d.deliveries} deliveries and no match was found in the records supplied.`, d.waiting > 0 && ` ${count(d.waiting, "older recall")} still ${d.waiting === 1 ? "waits" : "wait"} for a turn, newest first.`),
      el("ul", { className: "sources" }, ...d.sources.map(source)),
      d.clear.latest.length > 0 && el("details", {}, el("summary", {}, `The latest ${d.clear.latest.length} without a match`), el("ul", {}, ...d.clear.latest.map((c) => el("li", {}, c.url ? outside(c.url, c.title) : c.title, ` ${c.source}`)))),
      el("p", {}, link("/test", "See how it decides, and try to break it"))),
  ];
}

// --- One recall ----------------------------------------------------------------------------------------------------

/** Our record next to the exact words of the notice. */
const proof = (c, l, verdict) =>
  el("article", { className: `proof ${verdict}` },
    el("header", {}, tag(l.decision?.action ?? verdict), el("h2", {}, name(l))),
    el("div", { className: "sides" },
      el("div", {}, el("h3", {}, "On our shelf"),
        el("dl", {}, el("dt", {}, "Brand"), el("dd", {}, l.brand), el("dt", {}, "Product"), el("dd", {}, l.name), el("dt", {}, "Size"), el("dd", {}, l.size),
          el("dt", {}, "Code"), el("dd", { className: "mono" }, l.label?.code ?? l.code ?? "Not in our records"), el("dt", {}, "Received"), el("dd", {}, `${date(l.received)} from ${l.supplier}`))),
      el("div", {}, el("h3", {}, "In the notice, word for word"), quote(l.quote, l), el("p", {}, outside(c.url, "Read the whole notice")))),
    el("p", { className: "reason" }, `${l.reason.replace(/\.$/, "")}. `, l.kept && "Kept from the earlier notice. ", l.heldEarlier && "Already on hold because of another recall. ", l.ask && !l.askedCode && el("b", {}, `${l.ask}.`)),
    l.askedCode && el("p", { className: "reason" }, given(l) || el("b", {}, "The recall covers only some lots, and we do not know the code of this delivery.")),
    l.decision ? decided(c, l)
      : el("div", { className: "row" }, l.askedCode && verdict !== "hold" && link("/label", "Check this label", "button"),
        verdict !== "no_match" && el("button", { type: "button", className: verdict === "hold" || !l.askedCode ? "button" : "button plain", onclick: () => askPerson(c, l) }, "Decide about this delivery")));

const stepList = (id, n) => {
  const list = el("ol", { className: "steps" });
  const details = el("details", {}, el("summary", {}, `Show all ${n} steps`), list);
  details.addEventListener("toggle", async () => {
    if (!details.open) return;
    try {
      list.replaceChildren(...(await (await fetch(`/api/cases/${id}/steps`)).json()).map(step));
    } catch {
      list.replaceChildren(el("li", {}, "The steps could not be loaded. Close and open this to try again."));
    }
  });
  return details;
};

const change = (x) =>
  el("li", {}, x.near && `In the line that starts “${x.near.trim()}”: `, x.was && x.now ? "Changed from " : x.was ? "No longer there: " : "Added: ",
    x.was && el("q", {}, x.was), x.was && x.now && " to ", x.now && el("q", {}, x.now));

function recall(d, id) {
  const c = d.cases.find((x) => x.id === id);
  if (!c) return missing("This recall is not on the board now", "It may have changed since, or it no longer names a delivery here.");
  band(c.title, el("p", {}, `${c.hazard.replace(/\.$/, "")}. ${STATUS[c.status]}`), el("p", { className: "meta" }, outside(c.url, c.source)));
  const cleared = c.cleared.filter((l) => l.askedCode);
  const others = c.cleared.filter((l) => !l.askedCode);
  const { dishes, batches } = c.affected;
  const touched = [...c.hold, ...c.check].filter((l) => l.decision?.action !== "released");
  return [
    el("div", { className: "proofs" }, ...c.hold.map((l) => proof(c, l, "hold")), ...c.check.map((l) => proof(c, l, "check")), ...cleared.map((l) => proof(c, l, "no_match")),
      !c.hold.length && !c.check.length && !cleared.length && el("p", { className: "proof" }, c.status === "done" ? "No match found in the records supplied." : `${STATUS[c.status]}.`)),
    c.earlier.length > 0 && section("This recall changed",
      el("p", { className: "lede" }, "The FDA changed the notice, so the case was opened again. Holds stay until a person ends them.", c.changes?.reason && el("span", {}, " The reason was ", el("q", {}, c.changes.reason[0]), " and is now ", el("q", {}, c.changes.reason[1]), ".")),
      c.changes?.list.length > 0 && el("details", {}, el("summary", {}, "What changed in the notice"), el("ul", {}, ...c.changes.list.map(change), c.changes.more > 0 && el("li", {}, `And ${count(c.changes.more, "more line")}`))),
      ...c.earlier.map((e) => el("p", {}, "Before: ", e.url ? outside(e.url, e.title) : e.title, `, read ${ago(e.read_at)}`))),
    touched.length > 0 && section("Where it went",
      el("div", { className: "flow" },
        el("div", {}, el("h3", {}, "Delivery"), el("ul", {}, ...touched.map((l) => el("li", {}, name(l), el("small", {}, `Received ${date(l.received)}`))))),
        icon("arrow-right"),
        el("div", {}, el("h3", {}, "Dishes"), dishes.length ? el("ul", {}, ...dishes.map((x) => el("li", {}, x.name))) : el("p", {}, "No recipe uses it")),
        icon("arrow-right"),
        el("div", {}, el("h3", {}, "Batches"), batches.length ? el("ul", {}, ...batches.map((b) => el("li", {}, el("span", { className: "mono" }, b.id), ` ${dishes.find((x) => x.id === b.recipe)?.name ?? ""}`, el("small", {}, `${count(b.portions, "portion")}, made ${date(b.made)}`)))) : el("p", {}, "No batch made since it arrived")))),
    others.length > 0 && section("Also checked, no match found", el("ul", { className: "plainlist two" }, ...others.map((l) => el("li", {}, el("h3", {}, name(l)), el("p", {}, `${l.reason.replace(/\.$/, "")}.`))))),
    section("How this was decided", el("p", { className: "lede" }, "Two agents give an opinion, the second from other material than the first. Fixed rules compare the codes and make the decision. Every step is kept."), stepList(c.id, c.steps), ...c.earlier.map((e) => el("div", {}, el("h3", {}, `Before the change: ${e.title}`), stepList(e.id, e.steps)))),
  ];
}

// --- Check a label -------------------------------------------------------------------------------------------------

function labels(d) {
  const asked = d.cases.flatMap((c) => ["check", "hold", "cleared"].flatMap((v) => c[v].filter((l) => l.askedCode && open(l)).map((l) => ({ c, l, v: v === "cleared" ? "no_match" : v }))));
  asked.sort((a, b) => !!a.l.label - !!b.l.label);
  const first = asked[0];
  band(first && !first.l.label ? `What does the ${first.l.brand} label say?` : asked.length ? "Labels that were checked" : "No label needs a check",
    el("p", {}, asked.length ? "Some recalls cover only certain lots. The code on the label tells whether this delivery is one of them." : "When a recall covers only certain lots and we do not know a delivery’s code, it is listed here."));
  return [
    asked.length
      ? el("div", { className: "proofs" }, ...asked.map(({ c, l, v }) =>
        el("article", { className: `proof ${v}` }, el("header", {}, tag(v), el("h2", {}, name(l))),
          el("div", { className: "sides" },
            el("div", {}, el("p", {}, `${l.size}, received ${date(l.received)} from ${l.supplier}. ${c.hazard.replace(/\.$/, "")}.`), l.label && el("p", {}, given(l)), el("p", {}, `${l.reason.replace(/\.$/, "")}.`), el("p", {}, link(`/recall/${c.id}`, "See the recall"))),
            codeForm(c, l, load)))))
      : el("div", { className: "tickets" }, el("p", { className: "ticket none" }, "Nothing to do here. ", link("/", "Back to the holds"))),
    asked.length > 0 && section("What happens with the code", el("ul", { className: "plainlist three" },
      el("li", {}, el("h3", {}, "It is in the notice"), el("p", {}, "The delivery goes on hold at once.")),
      el("li", {}, el("h3", {}, "It is not in the notice"), el("p", {}, "You confirm the code first. A photo read by an AI never clears a delivery by itself.")),
      el("li", {}, el("h3", {}, "It cannot be compared"), el("p", {}, "The delivery stays here, and a person compares the label with the notice.")))),
  ];
}

// --- Screens and data ----------------------------------------------------------------------------------------------

function missing(title = "This page does not exist", text = "The address may have a typing mistake.") {
  band(title, el("p", {}, text), link("/", "Go to the holds", "button light"));
  return [];
}

const state = { data: null, text: "" };
function render() {
  const { pathname } = location;
  const one = /^\/recall\/(\d+)$/.exec(pathname);
  for (const a of document.querySelectorAll("nav a")) a.getAttribute("href") === pathname ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current");
  // The test page needs no cases, so it also works while they cannot be loaded.
  if (pathname === "/test") {
    if (!main.querySelector(".lab")) main.replaceChildren(...testPage(band));
  } else if (!state.data) return;
  else main.replaceChildren(...(pathname === "/" ? home(state.data) : pathname === "/label" ? labels(state.data) : one ? recall(state.data, Number(one[1])) : missing()).filter(Boolean));
  document.title = `${hero.querySelector("h1").textContent.replace(/\.$/, "")} | Holdfast`;
}

/** Shows the newest data. Returns how long to wait before asking again. */
async function load() {
  let wait = 30_000;
  try {
    const r = await fetch("/api/cases");
    if (!r.ok) throw new Error(r.status);
    const text = await r.text();
    if (text !== state.text) {
      const typing = document.activeElement;
      Object.assign(state, { text, data: JSON.parse(text) });
      render();
      if (main.contains(typing)) typing.focus(); // moving a form takes the cursor out of it
    }
    offline.hidden = true;
    if (state.data.cases.some((c) => c.status === "open")) wait = 5_000;
  } catch (e) {
    console.error(e);
    offline.hidden = false;
    offline.textContent = state.data ? "No connection. You see the last holds we could load." : "The holds could not be loaded. Trying again every 30 seconds.";
  }
  return wait;
}

// Links inside the app change the screen without loading everything again.
document.addEventListener("click", (e) => {
  const a = e.target.closest("a");
  if (!a || a.origin !== location.origin || a.target || a.hash || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button) return;
  e.preventDefault();
  if (a.pathname !== location.pathname) history.pushState(null, "", a.pathname);
  show();
});
function show() {
  render();
  scrollTo(0, 0);
  hero.querySelector("h1").focus({ preventScroll: true });
}
addEventListener("popstate", show);

render();
const refresh = async () => setTimeout(refresh, await load());
refresh();
