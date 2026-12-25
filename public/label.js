// Two ways to answer "photograph the lot code": a photo, or typing.
import { el, icon, post } from "./dom.js";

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

const forms = new Map();
/** Kept between refreshes, so nothing half typed is lost. changed: called after the server saved something. */
export function codeForm(c, l, changed) {
  const key = `${c.id} ${l.id}`;
  if (!forms.has(key)) forms.set(key, newCodeForm(c, l, changed));
  return forms.get(key);
}

function newCodeForm(c, l, changed) {
  const send = (kind, body) => post(`/api/cases/${c.id}/lines/${l.id}/${kind}`, body);
  const photo = el("input", { type: "file", accept: "image/*", capture: "environment" }); // phones open the camera
  const code = el("textarea", { rows: 2, maxLength: 250, spellcheck: false, autocomplete: "off", autocapitalize: "characters", value: l.label?.code ?? "" });
  const yes = el("button", { type: "button", className: "button", hidden: true });
  const status = el("p", { tabIndex: -1, role: "status", className: "status" });
  const fields = el("fieldset", {}, el("legend", { className: "sr" }, `Code on the label of ${l.brand} ${l.name}`),
    el("label", { className: "button photo" }, icon("camera"), "Take a photo of the code", photo),
    el("label", { className: "field" }, "Or type the code or date as printed, one per line", code),
    el("button", { type: "submit", className: "button plain" }, "Check this code"), status, yes);
  const box = el("form", { className: "code" }, fields, el("p", { className: "note" }, "Photos are read by Google’s Gemini and are not kept here."));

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
    await changed();
  };
  photo.addEventListener("change", () => {
    const [file] = photo.files;
    if (!file) return;
    run("Reading the photo. This takes a few seconds.", async () => {
      const answer = await send("photo", { image: await shrink(file) });
      code.value = answer.read;
      await finish(answer, "We read");
    }).finally(() => (photo.value = "")); // the same photo can be chosen again
  });
  box.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!code.value.trim()) {
      status.textContent = "Type the code from the label first.";
      return code.focus();
    }
    run("Checking the code…", async () => finish(await send("code", { code: code.value }), "You typed"));
  });
  yes.addEventListener("click", () => run("Saving the code…", async () => finish(await send("code", { code: code.value, confirmed: true }))));
  code.addEventListener("input", () => (yes.textContent = "The label says exactly what I typed above"));
  return box;
}

export const given = (l) =>
  l.label && `The label says ${l.label.code.replaceAll("\n", " and ")}. ${l.label.how === "photo" ? "Read from a photo" : "Typed by staff"}${l.label.confirmed ? ", confirmed by a person" : l.label.how === "photo" ? ", not confirmed by a person yet" : ""}.`;
