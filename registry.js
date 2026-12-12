// Gittensor's configured pool split, before eligibility checks and any recycling.
// Defaults and caps follow entrius/gittensor@884ce17, constants.py and load_weights.py.
(function () {
  'use strict';

  const MAX_CUT = 0.5;
  const SHARE_TOLERANCE = 1e-9;

  function object(value, path) {
    if (Object.prototype.toString.call(value) !== '[object Object]') {
      throw new TypeError(`${path} must be a JSON object`);
    }
    return value;
  }

  function number(value, path, low = 0, high = 1, integer = false) {
    if (!Number.isFinite(value) || value < low || value > high ||
        (integer && !Number.isSafeInteger(value))) {
      throw new RangeError(`${path} must be ${integer ? 'an integer' : 'a number'} in [${low}, ${high}]`);
    }
    return value;
  }

  // Null eligibility overrides inherit the upstream defaults; zero is an override.
  const countRange = [0, Number.MAX_SAFE_INTEGER, true];
  const eligibilityRanges = {
    min_valid_merged_prs: countRange, min_credibility: [0, 1],
    excessive_pr_penalty_base_threshold: countRange, max_open_pr_threshold: countRange,
    open_pr_threshold_token_score: [Number.MIN_VALUE, Number.MAX_VALUE],
    min_valid_solved_issues: countRange, min_issue_credibility: [0, 1],
    min_token_score_for_valid_issue: [0, Number.MAX_VALUE],
    open_issue_spam_base_threshold: countRange, max_open_issue_threshold: countRange,
    open_issue_spam_token_score_per_slot: [Number.MIN_VALUE, Number.MAX_VALUE],
  };
  const scoringRanges = {
    pr_lookback_days: [1, 90, true], open_pr_collateral_percent: [0, 1],
    review_penalty_rate: [Number.MIN_VALUE, 1], standard_issue_multiplier: [1, 5],
    maintainer_issue_multiplier: [1, 5], src_tok_saturation_scale: [10, 500],
    time_decay: {
      grace_period_hours: [0, 168, true], sigmoid_midpoint_days: [1, 90],
      sigmoid_steepness: [0.01, 5], min_multiplier: [0, 1],
    },
  };

  function validateOverrides(value, ranges, path) {
    for (const [key, entry] of Object.entries(object(value ?? {}, path))) {
      const field = path + '.' + key;
      if (!Object.hasOwn(ranges, key)) throw new TypeError(`Unknown setting ${field}`);
      if (entry == null) continue;
      if (Array.isArray(ranges[key])) number(entry, field, ...ranges[key]);
      else validateOverrides(entry, ranges[key], field);
    }
  }

  // Avoid reporting tiny arithmetic artifacts such as 0.30000000000000004.
  const clean = value => Number(value.toPrecision(15));

  function repository(config, path, pool) {
    object(config, path);
    const { emission_share: share, issue_discovery_share: issueShare = 0.5,
      maintainer_cut: cut = 0, default_label_multiplier: fallback = 1,
      label_multipliers: multipliers, eligibility, scoring } = config;
    number(share, path + '.emission_share');
    number(issueShare, path + '.issue_discovery_share');
    number(cut, path + '.maintainer_cut');
    number(fallback, path + '.default_label_multiplier', 0, Number.MAX_VALUE);
    validateOverrides(eligibility, eligibilityRanges, path + '.eligibility');
    validateOverrides(scoring, scoringRanges, path + '.scoring');
    if (config.fixed_base_score != null) number(config.fixed_base_score, path + '.fixed_base_score', 0, 100);
    if (Object.hasOwn(config, 'trusted_label_pipeline') && typeof config.trusted_label_pipeline !== 'boolean') {
      throw new TypeError(`${path}.trusted_label_pipeline must be a boolean`);
    }
    const branches = config.additional_acceptable_branches;
    if (branches != null && (!Array.isArray(branches) || branches.some(b => typeof b !== 'string' || !b.trim()))) {
      throw new TypeError(`${path}.additional_acceptable_branches must be an array of branch patterns`);
    }
    const labels = [];
    const weights = object(multipliers ?? {}, path + '.label_multipliers');
    for (const pattern of Object.keys(weights).sort()) {
      if (!pattern.trim()) throw new TypeError(`${path}.label_multipliers has a blank pattern`);
      if (number(weights[pattern], path + '.label_multipliers.' + pattern, 0, Number.MAX_VALUE) > 0) {
        labels.push(pattern);
      }
    }
    const allocated = pool * share;
    const maintainer = allocated * Math.min(cut, MAX_CUT);
    return {
      allocated: clean(allocated), contributor: clean(allocated - maintainer), maintainer: clean(maintainer),
      issueShare, labelRequired: fallback === 0, labels,
      minMerged: eligibility?.min_valid_merged_prs ?? 3,
      minCredibility: eligibility?.min_credibility ?? 0.8,
    };
  }

  function snapshot(input, side) {
    const { ossShare, repositories } = object(input, side);
    number(ossShare, side + '.ossShare');
    const entries = new Map();
    let sum = 0, maintainer = 0;
    for (const [rawName, config] of Object.entries(object(repositories, side + '.repositories'))) {
      const name = rawName.toLowerCase();
      const path = `${side}.repositories[${rawName}]`;
      if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9._-]+$/.test(name) || /\/(?:\.|\.\.)$/.test(name)) {
        throw new TypeError(`${path} must use owner/repository format`);
      }
      if (entries.has(name)) throw new TypeError(`${path} duplicates an existing repository`);
      const row = repository(config, path, ossShare);
      entries.set(name, row);
      sum += config.emission_share;
      maintainer += row.maintainer;
    }
    if (sum > 1 + SHARE_TOLERANCE) {
      throw new RangeError(`${side}.repositories total emission_share exceeds 1`);
    }
    const allocated = ossShare * Math.min(1, clean(sum));
    const summary = {
      ossShare, count: entries.size, allocated: clean(allocated),
      contributor: clean(allocated - maintainer), maintainer: clean(maintainer),
      unallocated: clean(ossShare - allocated), compute: clean(1 - ossShare),
    };
    return { summary, entries };
  }

  // Compare the projected allocation and eligibility fields, independent of JSON key order.
  function compare(before, after) {
    const a = snapshot(before, 'before');
    const b = snapshot(after, 'after');
    const names = new Set([...a.entries.keys(), ...b.entries.keys()]);
    const result = { before: a.summary, after: b.summary, removed: 0, added: 0, changed: 0, rows: [] };
    for (const name of Array.from(names).sort()) {
      const left = a.entries.get(name) ?? null;
      const right = b.entries.get(name) ?? null;
      let status = 'unchanged';
      if (!left) status = 'added';
      else if (!right) status = 'removed';
      else if (JSON.stringify(left) !== JSON.stringify(right)) status = 'changed';
      if (status !== 'unchanged') result[status]++;
      result.rows.push({ name, before: left, after: right, status });
    }
    return result;
  }

  const api = Object.freeze({ compare });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.TempoRegistry = api;
})();
