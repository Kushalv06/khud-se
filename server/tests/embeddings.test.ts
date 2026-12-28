import test from "node:test";
import assert from "node:assert/strict";
import { cosineSimilarity } from "../src/lib/embeddings";

test("identical vectors have cosine similarity 1", () => {
  const sim = cosineSimilarity([1, 2, 3], [1, 2, 3]);
  assert.ok(Math.abs(sim - 1) < 1e-12);
});

test("orthogonal vectors have cosine similarity 0", () => {
  assert.equal(cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
});

test("opposite vectors have cosine similarity -1", () => {
  const sim = cosineSimilarity([1, -2, 3], [-1, 2, -3]);
  assert.ok(Math.abs(sim + 1) < 1e-12);
});

test("mismatched lengths return 0", () => {
  assert.equal(cosineSimilarity([1, 2], [1, 2, 3]), 0);
});

test("zero or empty vectors return 0", () => {
  assert.equal(cosineSimilarity([0, 0, 0], [1, 2, 3]), 0);
  assert.equal(cosineSimilarity([], []), 0);
});

