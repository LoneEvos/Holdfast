import { DailyLimit, caseSteps, openCase, overview } from "./lib/cases.ts";
import { drillState, isFault, startDrill } from "./lib/drills.ts";
import { findNotice } from "./lib/fda.ts";
import { Refused, giveCode, givePhoto } from "./lib/labels.ts";
import { decideByHand, isDecision } from "./lib/people.ts";
import { mayStartRun, tidyCodes } from "./lib/rules.ts";
import { watch } from "./lib/watch.ts";

export { RecallWorkflow } from "./workflows/recall.ts";

const refuse = (status: number, error: string) => Response.json({ error }, { status });

/** Body: { "url": "https://www.fda.gov/safety/recalls-market-withdrawals-safety-alerts/..." } */
async function startCase(request: Request) {
  if (!mayStartRun(request.cf?.country)) return refuse(403, "New runs are not available in your region. Saved runs are on the home page.");
  const body = await request.json<{ url?: unknown }>().catch(() => null);
  if (typeof body?.url !== "string") return refuse(400, "Send a url");
  try {
    const versionId = await findNotice(body.url);
    if (!versionId) return refuse(422, "That notice is not about food");
    return Response.json(await openCase(versionId));
  } catch (e) {
    if (e instanceof DailyLimit) return refuse(429, "Today's limit for new runs is used up. Saved runs are on the home page.");
    console.error(e);
    return refuse(422, "That recall is not saved here yet, or the link is not an FDA recall notice");
  }
}

// The page shrinks photos to fit. Reading and passing on 0.7 MB of JSON text takes about 1 ms of computing.
const MAX_BYTES = { photo: 1_000_000, code: 2_000 };

/** Body: { "image": "<JPEG as base64>" } for a photo, or { "code": "one per line", "confirmed": true } for a typed or confirmed code. */
async function answerLabel(request: Request, caseId: number, lineId: string, kind: "photo" | "code") {
  if (kind === "photo" && !mayStartRun(request.cf?.country)) return refuse(403, "Photos cannot be read in your region. Type the code instead.");
  const size = request.headers.get("content-length");
  if (!size || Number(size) > MAX_BYTES[kind]) return refuse(413, kind === "photo" ? "This photo is too large. Take a closer photo of the code, or type it." : "This text is too long for a label code.");
  const body = await request.json<{ image?: unknown; code?: unknown; confirmed?: unknown }>().catch(() => null);
  try {
    if (kind === "photo") {
      // Every JPEG starts like this. The page turns other pictures into JPEG before sending.
      if (typeof body?.image !== "string" || !body.image.startsWith("/9j/")) return refuse(415, "Only photos can be read here. Choose a picture, or type the code.");
      return Response.json(await givePhoto(caseId, lineId, body.image));
    }
    const code = typeof body?.code === "string" ? tidyCodes(body.code) : null;
    if (!code) return refuse(400, "Type the code as printed, one per line. A code has at least one number and at most 40 characters.");
    return Response.json(await giveCode(caseId, lineId, code, body?.confirmed === true));
  } catch (e) {
    if (e instanceof Refused) return refuse(e.status, e.message);
    throw e;
  }
}

/** Body: { "action", "reason", "role" }, each one of the answers in lib/people.ts. */
async function answerByHand(request: Request, caseId: number, lineId: string) {
  const body = await request.json().catch(() => null);
  if (!isDecision(body)) return refuse(400, "Choose what to do, why, and who decides.");
  if (!(await decideByHand(caseId, lineId, body))) return refuse(409, "This delivery is no longer on hold here. Reload the page.");
  return Response.json({ ok: true });
}

/** Body: { "fault": one of FAULTS in lib/practice.ts } */
async function breakIt(request: Request) {
  const body = await request.json<{ fault?: unknown }>().catch(() => null);
  if (!isFault(body?.fault)) return refuse(400, "Unknown test");
  // With every AI switched off nothing is sent to Google, so that test may run anywhere.
  if (body.fault !== "ai" && !mayStartRun(request.cf?.country)) return refuse(403, "Google does not allow its free AI in your region. The test that switches off every AI still works.");
  try {
    return Response.json(await startDrill(body.fault));
  } catch (e) {
    if (e instanceof DailyLimit) return refuse(429, "Today's practice runs are used up, to protect the free AI allowance. More become free every hour.");
    throw e;
  }
}

// Everything else is a file in public/, which Cloudflare serves without running this code.
export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    // Another site can make a visitor's browser send plain text or a form, but not JSON.
    if (request.method === "POST" && !request.headers.get("content-type")?.startsWith("application/json")) return refuse(415, "Send JSON");
    const steps = /^\/api\/cases\/(\d{1,9})\/steps$/.exec(pathname);
    if (steps && request.method === "GET") return Response.json(await caseSteps(Number(steps[1])));
    const label = /^\/api\/cases\/(\d{1,9})\/lines\/(L\d{2})\/(photo|code)$/.exec(pathname);
    if (label && request.method === "POST") return answerLabel(request, Number(label[1]), label[2], label[3] as "photo" | "code");
    const hand = /^\/api\/cases\/(\d{1,9})\/lines\/(L\d{2})\/decision$/.exec(pathname);
    if (hand && request.method === "POST") return answerByHand(request, Number(hand[1]), hand[2]);
    const drill = /^\/api\/practice\/(\d{1,9})$/.exec(pathname);
    if (drill && request.method === "GET") {
      const state = await drillState(Number(drill[1]));
      return state ? Response.json(state) : refuse(404, "Not found");
    }
    if (pathname === "/api/practice" && request.method === "POST") return breakIt(request);
    if (pathname !== "/api/cases") return refuse(404, "Not found");
    if (request.method === "GET") return Response.json(await overview());
    if (request.method === "POST") return startCase(request);
    return refuse(405, "Use GET or POST");
  },
  scheduled: watch,
} satisfies ExportedHandler<Env>;
