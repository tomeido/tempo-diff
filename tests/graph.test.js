"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const { compare } = require("../graph.js");

function graph(block, overrides = {}) {
  return { netuid: 74, block, hotkeys: ["A", "B", "C"], emission: [1, 2, 0], ...overrides };
}

test("keeps UID zero distinct from missing, matches moves by hotkey, appends exits in old UID order", () => {
  const before = graph(10, { hotkeys: ["A", "B", "C", "D"], emission: [1, 2, 0, 1] });
  const after = graph(20, { hotkeys: ["B", "E", "C"], emission: [0, 6, "2"] });
  const result = compare(before, after);
  assert.deepEqual(result, {
    netuid: 74,
    before: { block: 10, count: 4, positive: 3, total: "4", topShare: 0.5 },
    after: { block: 20, count: 3, positive: 2, total: "8", topShare: 0.75 },
    joined: 1, departed: 2, moved: 1, reused: 2,
    rows: [
      { uid: 0, hotkey: "B", prevUid: 1, before: "2", after: "0", status: "moved" },
      { uid: 1, hotkey: "E", prevUid: null, before: null, after: "6", status: "joined" },
      { uid: 2, hotkey: "C", prevUid: 2, before: "0", after: "2", status: "stayed" },
      { uid: null, hotkey: "A", prevUid: 0, before: "1", after: null, status: "departed" },
      { uid: null, hotkey: "D", prevUid: 3, before: "1", after: null, status: "departed" },
    ],
  });
  assert.deepEqual(JSON.parse(JSON.stringify(result)), result);
});

test("a slot swap reuses two UIDs with no churn in the hotkey set", () => {
  const r = compare(graph(20), graph(21, { hotkeys: ["C", "B", "A"] }));
  assert.deepEqual([r.joined, r.departed, r.moved, r.reused], [0, 0, 2, 2]);
  assert.equal(r.rows[2].prevUid, 0);
});

test("subnet growth adds UIDs without counting them as reassignments", () => {
  const r = compare(graph(0, { hotkeys: ["A"], emission: [4] }), graph(1));
  assert.deepEqual([r.joined, r.departed, r.moved, r.reused], [2, 0, 0, 0]);
});

test("zero totals give zero share, and totals can exceed even u64 without rounding", () => {
  const max = "18446744073709551615";
  const r = compare(graph(1, { emission: [0, "0", 0] }), graph(2, { emission: [max, max, 0] }));
  assert.deepEqual(r.before, { block: 1, count: 3, positive: 0, total: "0", topShare: 0 });
  assert.equal(r.after.total, "36893488147419103230");
  assert.equal(r.after.topShare, 0.5);
  assert.equal(r.rows[1].after, max);
});

test("keys are case sensitive, unmodified, and safe even if they are JS property names", () => {
  const hotkeys = Object.freeze(["a", "A", "__proto__", "constructor"]);
  const emission = Object.freeze([1, 2, 3, 4]);
  const options = { network: "finney", network_registered_at: 5, hotkeys, emission, num_uids: 4 };
  const result = compare(Object.freeze(graph(5, options)), Object.freeze(graph(6, options)));
  assert.equal(result.reused, 0);
  assert.deepEqual(result.rows.map(row => row.hotkey), hotkeys);
});

test("does not cross networks, subnet IDs, subnet generations, or reverse time", () => {
  for (const block of [9, 10]) assert.throws(() => compare(graph(10), graph(block)), /block/);
  assert.throws(() => compare(graph(10), graph(11, { netuid: 75 })), /netuid/);
  for (const [field, a, b] of [["network", "finney", "test"], ["network_registered_at", 3, 7]]) {
    const oldGraph = graph(10, { [field]: a });
    const newGraph = graph(11, { [field]: b });
    assert.throws(() => compare(oldGraph, newGraph), new RegExp(field));
    assert.throws(() => compare(oldGraph, graph(11)), new RegExp(field));
    assert.throws(() => compare(graph(10), newGraph), new RegExp(field));
  }
});

test("rejects invalid graphs and inconsistent vectors before diffing", () => {
  for (const graphLike of [null, false, [], 4, "", { graph: graph(10) }]) {
    assert.throws(() => compare(graphLike, graph(20)), /before/);
  }
  for (const bad of [
    { block: -1 }, { block: Number.MAX_SAFE_INTEGER + 1 }, { netuid: "74" }, { netuid: 65536 },
    { network_registered_at: 21 }, { network: "" }, { num_uids: 2 }, { num_uids: "3" },
    { hotkeys: [], emission: [] }, { hotkeys: "ABC" }, { hotkeys: ["A", "B", "A"] },
    { hotkeys: ["A", null, "C"] }, { hotkeys: ["", "B", "C"] }, { hotkeys: [" A", "B", "C"] },
    { hotkeys: ["A\nA", "B", "C"] }, { emission: null }, { emission: [1, 2] },
    { emission: [1, 2, 3, 4] }, { emission: new Array(3) },
  ]) {
    assert.throws(() => compare(graph(10), graph(20, bad)), /after/);
  }
});

test("no coercion, overflow, loss of integer precision, or fractional base units", () => {
  for (const value of [
    true, null, {}, [1], -1, 1.1, Infinity, NaN, Number.MAX_SAFE_INTEGER + 1,
    "", " 1", "01", "-1", "1.2", "5e10", "0x10", "18446744073709551616",
  ]) {
    assert.throws(() => compare(graph(1, { emission: [0, value, 2] }), graph(2)), /before\.emission\[1\]/);
  }
});

test("browser script and Node entry points yield identical serialized reports", () => {
  const browser = {};
  runInNewContext(readFileSync(require.resolve("../graph.js"), "utf8"), browser);
  const a = graph(1), b = graph(2);
  assert.equal(JSON.stringify(browser.TempoGraph.compare(a, b)), JSON.stringify(compare(a, b)));
});
