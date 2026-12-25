import assert from "node:assert/strict";
import { test } from "node:test";
import { secondOpinion } from "./agents.ts";

const weighed = (choice: "match" | "no_match" | "check", other = 0, different = 0) => ({ same: { choice, probabilities: { match: 0.1, no_match: 0.1, check: 0.1, [choice]: 0.9 } }, other_name: { noul: other }, different: { noul: different } });

test("the second opinion can only turn an agreement into a question, never into a clearance", () => {
  assert.equal(secondOpinion(weighed("no_match"), "no_match").decision, "no_match");
  assert.equal(secondOpinion(weighed("no_match", 0.6), "no_match").decision, "check");
  assert.equal(secondOpinion(weighed("match"), "match").decision, "match");
  assert.equal(secondOpinion(weighed("match", 0, 0.6), "match").decision, "check");
  // It disagrees by itself; the doubts do not change that.
  assert.equal(secondOpinion(weighed("match", 0, 0.9), "no_match").decision, "match");
  assert.equal(secondOpinion(weighed("no_match", 0.9), "match").decision, "no_match");
});

test("it never claims to be completely sure", () => {
  const a = weighed("match");
  a.same.probabilities.match = 1;
  assert.match(secondOpinion(a, "match").reason, /99% sure/);
});
