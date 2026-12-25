// The only file that talks to an AI provider. Gemini first, then three models at Groq when Gemini fails.
import { fault } from "./practice.ts";

type Schema = Record<string, unknown>;
export type Answer<T> = { data: T; provider: string; ms: number };

class Busy extends Error {
  seconds: number;
  constructor(seconds: number) {
    super("is at its free limit");
    this.seconds = seconds;
  }
}

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<any> {
  const off = fault();
  if (off === "ai" || (off === "google" && url.includes("googleapis.com"))) throw new Error("is switched off for this practice run");
  const r = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25_000),
  });
  if (r.status === 429) throw new Busy(Number(r.headers.get("retry-after")) || 60);
  if (!r.ok) throw new Error(`answered ${r.status}`); // the body is left out so provider text never reaches a page
  return r.json();
}

const GEMINI = "gemini-3.5-flash-lite";
async function gemini(key: string, input: unknown, schema: Schema, more = {}) {
  const j = await post("https://generativelanguage.googleapis.com/v1beta/interactions", { "x-goog-api-key": key, "Api-Revision": "2026-05-20" }, {
    model: GEMINI,
    input,
    response_format: { type: "text", mime_type: "application/json", schema },
    ...more,
  });
  const text = (j.steps ?? []).flatMap((s: any) => (s.type === "model_output" ? (s.content ?? []) : [])).map((c: any) => c.text ?? "").join("");
  return JSON.parse(text);
}

/** Groq counts its free limits per model (100 requests a day each), so when one is used up or fails, the next takes over. Best first in our tests. */
const groq = (name: string) => ({
  name,
  patient: false,
  key: () => process.env.GROQ_API_KEY,
  async ask(key: string, system: string, user: string, schema: Schema) {
    const j = await post("https://api.groq.com/openai/v1/chat/completions", { authorization: `Bearer ${key}` }, {
      model: name,
      temperature: 0,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
      response_format: { type: "json_schema", json_schema: { name: "answer", strict: true, schema } },
    });
    return JSON.parse(j.choices[0].message.content);
  },
});

const providers = [
  {
    name: GEMINI,
    patient: true,
    key: () => process.env.GEMINI_API_KEY,
    ask: (key: string, system: string, user: string, schema: Schema) => gemini(key, `${system}\n\n${user}`, schema),
  },
  groq("openai/gpt-oss-120b"),
  groq("openai/gpt-oss-20b"),
  groq("qwen/qwen3.8-27b"),
];

/**
 * Gemini's free tier allows 15 requests a minute, so at that limit we wait as long as it asks and try again.
 * A wait over a minute means the daily limit, so we move on to Groq, which is kept for that and for real failures.
 */
async function patiently<T>(call: () => Promise<T>): Promise<T> {
  for (let waits = 0; ; waits++) {
    try {
      return await call();
    } catch (e) {
      if (!(e instanceof Busy) || e.seconds > 60 || waits === 3) throw e;
      await new Promise((r) => setTimeout(r, e.seconds * 1000 + Math.random() * 3000));
    }
  }
}

/**
 * Asks about a photo (JPEG as base64 text). Only Gemini can see pictures and a person is waiting for the answer,
 * so there is no backup and no second try: they type the code instead. store: false keeps the photo out of Google's saved requests.
 */
export async function look<T>(system: string, jpeg: string, schema: Schema): Promise<Answer<T>> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("No AI key is set");
  const t = Date.now();
  const data = await gemini(key, [{ type: "text", text: system }, { type: "image", data: jpeg, mime_type: "image/jpeg" }], schema, { store: false });
  return { data, provider: GEMINI, ms: Date.now() - t };
}

const DECIDER = "gemini-decision-2";
export type Question = { type: "noul" | "choice"; instructions: string; criteria?: Record<string, string> };
/**
 * Asks fixed questions and gets a probability for each answer back, never text. The same input always gave the same answer in our tests.
 * Its free allowance is separate from the model above: 10,000 requests a day, and 50,000 tokens a minute, where we wait.
 */
export async function weigh(input: string, questions: Record<string, Question>): Promise<Answer<Record<string, any>>> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("No AI key is set");
  const t = Date.now();
  const { answers } = await patiently(() => post("https://generativelanguage.googleapis.com/v1beta/decisions", { "x-goog-api-key": key }, { model: DECIDER, input, questions }));
  if (Object.keys(questions).some((q) => !answers?.[q])) throw new Error("incomplete answer");
  return { data: answers, provider: DECIDER, ms: Date.now() - t };
}

/** good: a check in code. An answer that fails it is only used when no other model gives a better one. */
export async function ask<T>(system: string, user: string, schema: Schema, good: (data: T) => boolean = () => true): Promise<Answer<T>> {
  const errors: string[] = [];
  let weak: Answer<T> | undefined;
  for (const p of providers) {
    const key = p.key();
    if (!key) continue;
    const t = Date.now();
    try {
      const data = (await (p.patient ? patiently(() => p.ask(key, system, user, schema)) : p.ask(key, system, user, schema))) as T;
      const missing = (schema.required as string[]).filter((k) => !(k in (data as object)));
      if (missing.length) throw new Error("incomplete answer");
      const answer = { data, provider: p.name, ms: Date.now() - t };
      if (good(data)) return answer;
      weak ??= answer;
    } catch (e) {
      errors.push(`${p.name}: ${(e as Error).message}`);
    }
  }
  if (weak) return weak;
  throw new Error(errors.join("; ") || "No AI key is set");
}
