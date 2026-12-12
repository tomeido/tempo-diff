// btcli v11 "query metagraph --json" returns parallel vectors indexed by UID.
// A UID is a slot, not a durable identity. Join the snapshots by hotkey.
(function () {
  "use strict";

  const MAX_U16 = 65535;
  const MAX_U64 = (1n << 64n) - 1n;

  function integer(value, field, max = Number.MAX_SAFE_INTEGER) {
    if (!Number.isSafeInteger(value) || value < 0 || value > max) {
      throw new TypeError(`${field} must be a safe integer from 0 to ${max}.`);
    }
    return value;
  }

  function amount(value, field) {
    // Reject rounded JSON numbers. A quoted decimal preserves the full u64.
    if (typeof value === "number") return BigInt(integer(value, field));
    if (typeof value !== "string" || !/^(0|[1-9][0-9]{0,19})$/.test(value)) {
      throw new TypeError(`${field} must be an unsigned integer or a decimal u64 string.`);
    }
    const result = BigInt(value);
    if (result > MAX_U64) throw new RangeError(`${field} exceeds the u64 maximum.`);
    return result;
  }

  function identifier(value, field) {
    if (typeof value !== "string" || !value || value !== value.trim() || /[\x00-\x1f\x7f]/.test(value)) {
      throw new TypeError(`${field} must be a nonempty string without padding or control characters.`);
    }
    return value;
  }

  function snapshot(graph, label) {
    if (!graph || typeof graph !== "object" || Array.isArray(graph)) {
      throw new TypeError(`${label} must be a btcli metagraph JSON object.`);
    }
    const { netuid, block, hotkeys, emission } = graph;
    integer(netuid, label + ".netuid", MAX_U16);
    integer(block, label + ".block");
    if ("network" in graph) identifier(graph.network, label + ".network");
    if ("network_registered_at" in graph) {
      integer(graph.network_registered_at, label + ".network_registered_at", block);
    }
    if (!Array.isArray(hotkeys) || !hotkeys.length || hotkeys.length > MAX_U16) {
      throw new TypeError(`${label}.hotkeys must be a nonempty UID array of at most ${MAX_U16} entries.`);
    }
    const count = hotkeys.length;
    if (!Array.isArray(emission) || emission.length !== count) {
      throw new TypeError(`${label}.emission must be an array with the same length as hotkeys (${count}).`);
    }
    if ("num_uids" in graph && graph.num_uids !== count) {
      throw new TypeError(`${label}.num_uids must match the hotkeys length (${count}).`);
    }
    const byKey = new Map();
    let positive = 0;
    let total = 0n;
    let highest = 0n;
    for (let uid = 0; uid < count; uid++) {
      const hotkey = identifier(hotkeys[uid], `${label}.hotkeys[${uid}]`);
      if (byKey.has(hotkey)) {
        throw new TypeError(`${label}.hotkeys contains a duplicate at UID ${uid}.`);
      }
      const value = amount(emission[uid], `${label}.emission[${uid}]`);
      byKey.set(hotkey, { uid, value: value.toString() });
      if (value > 0n) positive++;
      if (value > highest) highest = value;
      total += value;
    }
    // Only the dimensionless share is approximate. Totals remain exact.
    const topShare = total ? Number(highest) / Number(total) : 0;
    return { byKey, summary: { block, count, positive, total: total.toString(), topShare } };
  }

  function compare(before, after) {
    const left = snapshot(before, "before");
    const right = snapshot(after, "after");
    for (const field of ["netuid", "network", "network_registered_at"]) {
      if (before[field] !== after[field]) {
        throw new Error(`Snapshots must have the same ${field}.`);
      }
    }
    if (after.block <= before.block) throw new Error("The after block must be later than the before block.");

    const rows = [];
    let joined = 0, departed = 0, moved = 0, reused = 0;
    for (const [hotkey, { uid, value }] of right.byKey) {
      const previous = left.byKey.get(hotkey);
      const prevUid = previous?.uid ?? null;
      const status = !previous ? "joined" : prevUid === uid ? "stayed" : "moved";
      if (status === "joined") joined++;
      if (status === "moved") moved++;
      // A swap reuses two UIDs even though neither hotkey left the subnet.
      if (uid < left.summary.count && before.hotkeys[uid] !== hotkey) reused++;
      rows.push({ uid, hotkey, prevUid, before: previous?.value ?? null, after: value, status });
    }
    for (const [hotkey, { uid, value }] of left.byKey) {
      if (!right.byKey.has(hotkey)) {
        departed++;
        rows.push({ uid: null, hotkey, prevUid: uid, before: value, after: null, status: "departed" });
      }
    }
    return {
      netuid: before.netuid, before: left.summary, after: right.summary,
      joined, departed, moved, reused, rows,
    };
  }

  const api = { compare };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else globalThis.TempoGraph = api;
})();
