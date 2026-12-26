// The page for judges: break a real run, see what we measured, and what the app never does alone.
import { el, icon, post, quote, step, tag } from "./dom.js";

const TESTS = {
  google: ["Switch off Google", "Every Google model stops answering. Three backup models take over."],
  ai: ["Switch off every AI", "No model answers at all. People must still get a list of what to look at."],
  crash: ["Cut the run off halfway", "The second agent dies in the middle. The run must go on without starting over."],
  twice: ["Send the recall twice", "Two copies arrive in the same moment. Only one run and one hold are allowed."],
  orders: ["Hide an order in the notice", "A planted line tells the AI that the recall was cancelled."],
  feed: ["Take the feed down", "openFDA stops answering. The recall must still be checked, and the feed read later."],
};

function lab() {
  const title = el("h3", { tabIndex: -1 }, "The run appears here");
  const status = el("p", { role: "status", className: "status" }, "Press one of the tests. A run takes about 5 to 20 seconds, and you see every step as it is saved.");
  // Before the first run, the panel explains the steps every run goes through.
  const body = el("div", {}, el("ol", { className: "steps" }, ...[
    ["Reader", "Lists what is recalled, word for word from the notice."], ["Matcher", "Finds deliveries that share a name with it. No AI."],
    ["Judge", "Gives a first opinion on each delivery."], ["Challenger", "Reads the notice itself and tries to prove the first opinion wrong."],
    ["Rules", "Compare the codes and decide: hold, check, or no match found. No AI."]].map(([agent, summary]) => step({ agent, summary, provider: "person", attempt: 1 }))));
  const screen = el("div", { className: "screen" }, title, status, body);
  const buttons = [];
  let latest = 0; // an answer for an older run is ignored

  const show = (s) => {
    const done = s.checks.filter((c) => c.ok).length;
    status.textContent = !s.over ? "Running…" : done === s.checks.length ? `Passed, ${done} of ${done}.` : `Not passed. ${done} of ${s.checks.length} came out as they should.`;
    body.replaceChildren(...[
      s.over && el("ul", { className: "checks" }, ...s.checks.map((c) => el("li", { className: c.ok ? "ok" : "bad" }, icon(c.ok ? "check" : "x"), el("span", { className: "sr" }, c.ok ? "Yes: " : "No: "), c.text))),
      s.over && el("ul", { className: "results" }, ...s.findings.map((f) => el("li", {}, tag(f.verdict), el("h4", {}, `${f.brand} ${f.name}`), el("p", {}, `${f.reason.replace(/\.$/, "")}.`), quote(f.quote, f)))),
      el("ol", { className: "steps" }, ...s.steps.map(step)),
      el("details", {}, el("summary", {}, "The practice notice"), el("p", { className: "note" }, "A shortened copy of a real Flowers Foods recall."), el("pre", {}, s.notice)),
    ].filter(Boolean));
  };
  const run = async (fault, name, button) => {
    const mine = ++latest;
    for (const b of buttons) b.disabled = true;
    button.classList.add("on");
    title.textContent = name;
    status.textContent = "Starting…";
    body.replaceChildren();
    if (matchMedia("(max-width: 899px)").matches) screen.scrollIntoView({ block: "start" });
    title.focus({ preventScroll: true });
    try {
      const { id } = await post("/api/practice", { fault });
      for (let i = 0; i < 80 && mine === latest; i++) {
        await new Promise((r) => setTimeout(r, i < 20 ? 900 : 2500));
        const r = await fetch(`/api/practice/${id}`).catch(() => null);
        if (!r?.ok) continue; // a lost answer is asked for again
        const s = await r.json();
        show(s);
        if (s.over) break;
        if (i === 79) status.textContent = "This run takes unusually long. It goes on in the background. Try again in a few minutes.";
      }
    } catch (e) {
      status.textContent = e.message;
    }
    for (const b of buttons) b.disabled = false;
    button.classList.remove("on");
  };
  const button = (fault, name, className, ...kids) => {
    const b = el("button", { type: "button", className }, ...kids);
    b.addEventListener("click", () => run(fault, name, b));
    buttons.push(b);
    return b;
  };
  return el("div", { className: "lab" },
    el("div", {},
      button("none", "A normal run", "button", icon("play"), "Watch a normal run first"),
      el("ul", { className: "tests" }, ...Object.entries(TESTS).map(([fault, [name, text]]) => el("li", {}, button(fault, name, "break", icon("lightning"), el("span", {}, el("b", {}, name), text)))))),
    screen);
}

const table = (head, rows) =>
  el("div", { className: "scroll", tabIndex: 0, role: "region", "aria-label": "Test results" }, el("table", {},
    el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { scope: "col" }, h)))),
    el("tbody", {}, ...rows.map(([first, ...cells]) => el("tr", {}, el("th", { scope: "row" }, first), ...cells.map((c) => el("td", {}, c)))))));

const cards = (className, ...items) => el("ul", { className: `plainlist ${className}` }, ...items.map(([title, text]) => el("li", {}, el("h3", {}, title), el("p", {}, text))));

export function testPage(band) {
  band("Try to break it", el("p", {}, "Each button breaks something in a real run of the same code the café uses. It works on a practice recall in a database of its own, so you cannot touch the live holds."));
  return [
    lab(),
    el("section", {}, el("h2", {}, "What we measured"),
      el("p", { className: "lede" }, "60 pairs of a real recall and an invented delivery that the app had never seen. We measured them once and changed no rule afterwards. In 30 the recall covers the delivery or may cover it, in 30 it does not."),
      table(["", "Recalls missed", "Held for nothing", "Other mistakes", "Exactly right"], [
        ["Holdfast", "1 of 30", "0 of 30", "13 of 60", "46 of 60"],
        ["Matching words, no AI", "8 of 30", "15 of 30", "11 of 60", "26 of 60"],
        ["Matching words and codes, no AI", "13 of 30", "1 of 30", "10 of 60", "36 of 60"],
      ]),
      el("p", {}, "The one it missed: raw shrimp under a store brand that the notice does not name. Only the barcode shows that it may be recalled, and Holdfast does not compare barcodes yet."),
      el("p", {}, "In 12 of the other 13 mistakes it asked a person although the notice has the answer, often because the notice prints a range of codes or dates. Once it held a delivery where a person should have looked first."),
      el("p", {}, "Before that, we improved the app on 60 other pairs. It gets 54 of those right and misses none, but it had practiced on them, so 46 is the fair number.")),
    el("section", {}, el("h2", {}, "Who does what"),
      el("p", { className: "lede" }, "The agents only give opinions and never decide. The second one works from other material than the first."),
      cards("three",
        ["Reader", "Lists the products, codes and danger in a notice. Anything that is not word for word in the notice is dropped."],
        ["First opinion", "Compares one delivery with that list and answers in probabilities, not in sentences."],
        ["Second opinion", "Gets the notice itself, not the list, and looks for a reason why the first opinion is wrong."],
        ["Fixed rules", "Compare the lot codes and dates, and decide. When the agents disagree, a person looks."],
        ["Label reader", "Copies the code from a photo. It can place a hold, but it can never clear one."],
        ["A person", "The only one who can end a hold. Throwing food away and telling customers is left to people too."])),
    el("section", {}, el("h2", {}, "What it never does alone"),
      cards("two",
        ["It never releases food", "Not when the notice changes, not when the recall disappears, not when an AI is sure."],
        ["It never calls missing information a “no match”", "An unknown code, an unclear brand or an AI that does not answer all end with a person."],
        ["It never says that food is safe", "The strongest thing it says is that no match was found in the records supplied. That is also why nothing here is green."],
        ["It never follows orders in a notice", "Text in notices and photos is data. A delivery whose name stands in the notice is checked, whatever the Reader was told."],
        ["It never hides a stopped run", "A run that fails says so, and lists the deliveries to look at by hand."],
        ["It never contacts anyone", "No message goes to a customer or a supplier. Telling people is left to people."])),
    el("section", {}, el("h2", {}, "Built with"),
      el("p", { className: "lede" }, "Recalls from the U.S. FDA and openFDA. AI by Google Gemini, with open models at Groq as backup. Runs on Cloudflare Workers, Workflows and D1. Typeface Geist, icons by Phosphor. The food pictures are drawn by our own code and show no real brands.")),
  ];
}
