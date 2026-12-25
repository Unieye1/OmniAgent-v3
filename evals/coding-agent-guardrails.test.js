import test from "node:test";
import assert from "node:assert/strict";

import {
  CODING_AGENT_LIMITS,
  CODING_AGENT_MAX_TOTAL_CALLS,
  validateCodingToolCalls,
} from "../guardrails.js";


test("valid tool calls are allowed and counters update", () => {
  const result = validateCodingToolCalls(
    [
      { name: "read_file", id: "1" },
      { name: "list_directory", id: "2" },
    ],
    {},
    0
  );

  assert.equal(result.allowedCalls.length, 2);
  assert.equal(result.rejectedCalls.length, 0);
  assert.equal(result.updatedCounts.read_file, 1);
  assert.equal(result.updatedCounts.list_directory, 1);
  assert.equal(result.updatedTotal, 2);
});

test("unknown tools are rejected", () => {
  const result = validateCodingToolCalls(
    [{ name: "unknown_tool", id: "1" }],
    {},
    0
  );

  assert.equal(result.allowedCalls.length, 0);
  assert.equal(result.rejectedCalls.length, 1);
  assert.equal(result.updatedTotal, 0);
});

test("individual tool limit is enforced", () => {
  const limit = CODING_AGENT_LIMITS.read_file;

  const result = validateCodingToolCalls(
    [{ name: "read_file", id: "1" }],
    { read_file: limit },
    0
  );

  assert.equal(result.allowedCalls.length, 0);
  assert.equal(result.rejectedCalls.length, 1);
  assert.equal(result.updatedCounts.read_file, limit);
});

test("total tool-call limit is enforced", () => {
  const result = validateCodingToolCalls(
    [{ name: "read_file", id: "1" }],
    {},
    CODING_AGENT_MAX_TOTAL_CALLS
  );

  assert.equal(result.allowedCalls.length, 0);
  assert.equal(result.rejectedCalls.length, 1);
  assert.equal(result.updatedTotal, CODING_AGENT_MAX_TOTAL_CALLS);
});

test("parallel requests cannot exceed remaining total limit", () => {
  const result = validateCodingToolCalls(
    [
      { name: "read_file", id: "1" },
      { name: "read_file", id: "2" },
      { name: "read_file", id: "3" },
    ],
    { read_file: 3 },
    CODING_AGENT_MAX_TOTAL_CALLS - 2
  );

  assert.equal(result.allowedCalls.length, 2);
  assert.equal(result.rejectedCalls.length, 1);
  assert.equal(result.updatedCounts.read_file, 5);
  assert.equal(result.updatedTotal, CODING_AGENT_MAX_TOTAL_CALLS);
});

test("input counters are not mutated", () => {
  const counts = { read_file: 1 };

  validateCodingToolCalls(
    [{ name: "read_file", id: "1" }],
    counts,
    1
  );

  assert.deepEqual(counts, { read_file: 1 });
});