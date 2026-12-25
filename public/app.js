// Notice text and AI answers are only ever added as text, never as HTML.
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.filter(Boolean));
  return e;
};

const STATUS = { new: "Waiting for its turn", open: "Working", done: "Finished", failed: "Stopped before finishing. A person should read this notice" };

// The longest side in pixels, and the most base64 text the server takes.
const PHOTO = { side: 1280, max: 990_000 };

/** Shrinks a picture to a JPEG here, so little is sent and the server only passes it on. */
async function shrink(file) {
  if (!file.type.startsWith("image/")) throw new Error("Only photos can be read here. Choose a picture, or type the code.");
  const picture = await createImageBitmap(file).catch(() => {
    throw new Error("This browser cannot open that picture. Try another photo, or type the code.");
  });
  const scale = Math.min(1, PHOTO.side / Math.max(picture.width, picture.height));
  const canvas = Object.assign(document.createElement("canvas"), { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  const pen = canvas.getContext("2d");
  pen.imageSmoothingQuality = "high";
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.85, 0.6, 0.4]) {
    const text = canvas.toDataURL("image/jpeg", quality).split(",")[1];
    if (text?.length > 1000 && text.length <= PHOTO.max) return text;
  }
  throw new Error("This photo is too large to send. Take a closer photo of the code, or type it.");
}

async function send(c, l, kind, body) {
  const r = await fetch(`/api/cases/${c.id}/lines/${l.id}/${kind}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {
    throw new Error("No connection. Nothing was changed. Try again.");
  });
  const answer = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(answer.error ?? "Something went wrong. Nothing was changed. Try again.");
  return answer;
}

/** Two ways to answer "photograph the lot code": a photo, or typing. Kept between refreshes, so nothing half typed is lost. */
const forms = new Map();
function codeForm(c, l) {
  const key = `${c.id} ${l.id}`;
  if (!forms.has(key)) forms.set(key, newCodeForm(c, l));
  const { box, title } = forms.get(key);
  title.textContent = l.ask ? "Give the code on this label" : "Correct the code on this label";
  return box;
}
function newCodeForm(c, l) {
  const photo = el("input", { type: "file", accept: "image/*" });
  photo.setAttribute("capture", "environment"); // phones open the camera
  const code = el("textarea", { rows: 2, maxLength: 250, spellcheck: false, autocomplete: "off", autocapitalize: "characters", value: l.label?.code ?? "" });
  const check = el("button", { type: "submit" }, "Check this code");
  const yes = el("button", { type: "button", hidden: true });
  const status = el("p", { tabIndex: -1 });
  status.setAttribute("role", "status");
  const title = el("legend");
  const fields = el("fieldset", {}, title,
    el("label", {}, "Take or choose a photo of the code", photo),
    el("label", {}, "Or type the code or date as printed, one per line", code),
    check, status, yes);
  const box = el("form", { className: "code" }, fields);

  const ask = (first, more) => {
    status.textContent = `${first} ${code.value.trim().split(/\s*\n\s*/).join(" and ")}. Is this exactly what the label says? If not, correct it above. ${more}`;
    yes.textContent = "Yes, this is exactly what the label says";
    yes.hidden = false;
  };
  const run = async (busy, work) => {
    fields.disabled = true; // no second click while the first is under way
    yes.hidden = true;
    status.textContent = busy;
    try {
      await work();
    } catch (e) {
      status.textContent = e.message;
    }
    fields.disabled = false;
    status.focus(); // so keyboard and screen reader users land on the answer
  };
  const finish = async (answer, first) => {
    if (answer.confirm) return ask(first, answer.message);
    status.textContent = answer.message;
    await load();
  };
  photo.addEventListener("change", () => {
    const [file] = photo.files;
    if (!file) return;
    run("Reading the photo…", async () => {
      const answer = await send(c, l, "photo", { image: await shrink(file) });
      code.value = answer.read;
      await finish(answer, "We read");
    }).finally(() => (photo.value = "")); // the same photo can be chosen again
  });
  box.addEventListener("submit", (e) => {
    e.preventDefault();
    run("Checking the code…", async () => finish(await send(c, l, "code", { code: code.value }), "You typed"));
  });
  yes.addEventListener("click", () => run("Saving the code…", async () => finish(await send(c, l, "code", { code: code.value, confirmed: true }))));
  code.addEventListener("input", () => (yes.textContent = "The label says exactly what I typed above"));
  return { box, title };
}

const given = (l) => l.label && `Code on the label: ${l.label.code.replaceAll("\n", " and ")} (${l.label.how === "photo" ? "read from a photo" : "typed by staff"}${l.label.confirmed ? ", confirmed" : l.label.how === "photo" ? ", not confirmed by a person yet" : ""}). `;

const deliveries = (label, items, c) =>
  items.length > 0 &&
  el("div", {}, el("h3", {}, label), el("ul", {}, ...items.map((l) =>
    el("li", {}, `${l.brand} ${l.name}, ${l.size}, received ${l.received}. ${l.reason.replace(/\.$/, "")}. `, l.heldEarlier && "Already on hold from another recall. ", l.kept && "Kept from the earlier notice. ", l.askedCode && given(l), l.ask && el("strong", {}, `${l.ask}.`), el("br"), el("q", {}, l.quote), l.askedCode && codeForm(c, l)))));

const stepList = (c) => {
  const list = el("ol");
  const details = el("details", {}, el("summary", {}, `${c.steps} steps`), list);
  details.addEventListener("toggle", async () => {
    if (!details.open) return;
    try {
      const steps = await (await fetch(`/api/cases/${c.id}/steps`)).json();
      list.replaceChildren(...steps.map((s) => el("li", {}, `${s.agent}: ${s.summary} [${s.provider}, ${s.ms} ms]`)));
    } catch {
      list.replaceChildren(el("li", {}, "The steps could not be loaded. Close and open this to try again."));
    }
  });
  return details;
};

const change = (x) =>
  el("li", {}, x.near && `In the line that starts "${x.near.trim()}": `,
    x.was && x.now ? "Changed from " : x.was ? "No longer there: " : "Added: ",
    x.was && el("q", {}, x.was), x.was && x.now && " to ", x.now && el("q", {}, x.now));

/** What changed since the earlier notice of this recall, and a way to see the earlier cases. */
const reopened = (c) =>
  c.earlier.length > 0 &&
  el("div", {},
    el("p", {}, el("strong", {}, "Reopened: this recall changed. "),
      c.changes?.reason && el("span", {}, "The reason was ", el("q", {}, c.changes.reason[0]), " and is now ", el("q", {}, c.changes.reason[1]), ".")),
    c.changes?.list.length > 0 &&
      el("details", {}, el("summary", {}, "What changed in the notice"),
        el("ul", {}, ...c.changes.list.map(change), c.changes.more > 0 && el("li", {}, `And ${c.changes.more} more line${c.changes.more === 1 ? "" : "s"}`))),
    ...c.earlier.map((e) => el("div", {}, "Earlier: ", el("a", { href: e.url }, e.title), `, read ${ago(e.read_at)}`, stepList(e))));

const recall = (c) =>
  el("section", {},
    el("h2", {}, el("a", { href: c.url }, c.title)),
    el("p", {}, `Source: ${c.source}. ${STATUS[c.status]}. ${c.hazard}`),
    reopened(c),
    deliveries("Hold", c.hold, c),
    deliveries("Check", c.check, c),
    deliveries("No match found in the records supplied, because of the code on the label", c.cleared.filter((l) => l.askedCode), c),
    c.affected.dishes.length > 0 &&
      el("p", {}, `Dishes: ${c.affected.dishes.map((d) => d.name).join(", ")}. Batches: ${c.affected.batches.map((b) => `${b.id} (${b.made})`).join(", ") || "none"}.`),
    stepList(c));

const ago = (utc) => {
  const minutes = Math.round((Date.now() - Date.parse(`${utc.replace(" ", "T")}Z`)) / 60_000);
  const [n, unit] = minutes < 60 ? [minutes, "minute"] : minutes < 2880 ? [Math.round(minutes / 60), "hour"] : [Math.round(minutes / 1440), "day"];
  return new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(-n, unit);
};

const source = (s) =>
  el("li", {}, s.failing
    ? `${s.name}: could not be read ${ago(s.checked_at)}. ${s.ok_at ? `Showing data from ${ago(s.ok_at)}.` : "No data yet."}`
    : `${s.name}: up to date ${ago(s.ok_at)}`);

const page = (d) => [
  el("ul", {}, ...d.sources.map(source)),
  d.waiting > 0 && el("p", {}, `${d.waiting} saved recall${d.waiting === 1 ? " is" : "s are"} waiting to be checked.`),
  ...d.cases.map(recall),
  d.clear.count > 0 &&
    el("section", {},
      el("h2", {}, `${d.clear.count} recall${d.clear.count === 1 ? "" : "s"} with no match found in the records supplied`),
      el("details", {}, el("summary", {}, `Latest ${d.clear.latest.length}`), el("ul", {}, ...d.clear.latest.map((c) => el("li", {}, el("a", { href: c.url }, c.title), ` (${c.source})`))))),
].filter(Boolean);

const box = document.getElementById("cases");
let shown = "";
/** Shows the newest data. Returns how long to wait before asking again. */
async function load() {
  let wait = 30_000;
  try {
    const r = await fetch("/api/cases");
    if (!r.ok) throw new Error(r.status);
    const text = await r.text();
    const data = JSON.parse(text);
    if (text !== shown) {
      const typing = document.activeElement;
      box.replaceChildren(...page(data));
      if (box.contains(typing)) typing.focus(); // moving a form takes the cursor out of it
    }
    shown = text;
    if (data.cases.some((c) => c.status === "open")) wait = 5_000;
  } catch {
    if (!shown) box.replaceChildren(el("p", {}, "The recalls could not be loaded. Trying again soon."));
  }
  return wait;
}
const refresh = async () => setTimeout(refresh, await load());
refresh();
