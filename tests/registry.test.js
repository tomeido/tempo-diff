'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { compare } = require('../registry.js');

const empty = { ossShare: 1, repositories: {} };
const one = (overrides = {}, ossShare = 1) => ({
  ossShare, repositories: { 'org/project': { emission_share: 1, ...overrides } },
});

test('SN74 #1839 removes all three allocations, without reallocating them to compute', () => {
  const previous = {
    ossShare: 0.7,
    repositories: {
      'gittensor-ai-lab/sparkinfer': { emission_share: 0.25, maintainer_cut: 0.4 },
      'gittensor-model-hub/spark-hermes': { emission_share: 0.2, maintainer_cut: 0.5 },
      'coderbench/bittrellis': { emission_share: 0.05, maintainer_cut: 0.5 },
    },
  };
  const result = compare(previous, empty);
  assert.deepEqual(result.before, {
    ossShare: 0.7, count: 3, allocated: 0.35, contributor: 0.1925,
    maintainer: 0.1575, unallocated: 0.35, compute: 0.3,
  });
  assert.deepEqual(result.after, {
    ossShare: 1, count: 0, allocated: 0, contributor: 0, maintainer: 0,
    unallocated: 1, compute: 0,
  });
  assert.equal(result.removed, 3);
  assert.equal(result.added + result.changed, 0);
  assert.ok(result.rows.every(r => r.after === null && r.status === 'removed'));
  assert.equal(result.rows.find(r => r.name.endsWith('/sparkinfer')).before.contributor, 0.105);
});

test('defaults and explicit zero overrides survive the projection', () => {
  const old = one({ eligibility: { min_valid_merged_prs: null }, label_multipliers: null });
  const latest = one({
    eligibility: { min_credibility: 0, min_valid_merged_prs: 0 },
    maintainer_cut: 0.9, issue_discovery_share: 0,
    label_multipliers: { 'sh:r*:crown': 1, 'eval:none': 0, 'eval:S': 0.5 },
    default_label_multiplier: 0,
  });
  const result = compare(old, latest);
  assert.equal(result.changed, 1);
  assert.deepEqual(result.rows[0], {
    name: 'org/project', status: 'changed',
    before: {
      allocated: 1, contributor: 1, maintainer: 0, issueShare: 0.5,
      labelRequired: false, labels: [], minMerged: 3, minCredibility: 0.8,
    },
    after: {
      allocated: 1, contributor: 0.5, maintainer: 0.5, issueShare: 0,
      labelRequired: true, labels: ['eval:S', 'sh:r*:crown'], minMerged: 0, minCredibility: 0,
    },
  });
});

test('lowercase matching, stable row order, and equal label patterns across key orders', () => {
  const a = one({ emission_share: 0.4, label_multipliers: { X: 1, Y: 2 } });
  const b = { ossShare: 1, repositories: {
    'new/repo': { emission_share: 0.6 },
    'ORG/Project': { label_multipliers: { Y: 2, X: 1 }, emission_share: 0.4 },
  } };
  const result = compare(a, b);
  assert.equal(result.added, 1);
  assert.equal(result.changed, 0);
  assert.equal(result.rows[0].before, null);
  assert.deepEqual(result.rows.map(r => [r.name, r.status]), [
    ['new/repo', 'added'], ['org/project', 'unchanged'],
  ]);
});

test('a pool-only change changes the effective repo allocation', () => {
  const result = compare(one(), one({}, 0));
  assert.equal(result.changed, 1);
  assert.equal(result.rows[0].after.contributor, 0);
  assert.equal(result.after.compute, 1);
  assert.deepEqual(compare(empty, empty).rows, []);
});

test('reject missing snapshots and bad names instead of inferring an empty registry', () => {
  for (const invalid of [
    null, undefined, [], {}, { repositories: {} }, { ossShare: 1 },
    { ossShare: 1, repositories: [] }, { ossShare: 1, repositories: null },
    { ossShare: 1, repositories: { 'bad name': {} } },
    { ossShare: 1, repositories: { 'a/b': null } },
    { ossShare: 1, repositories: { 'a/b': { emission_share: 0 }, 'A/B': { emission_share: 0 } } },
  ]) {
    assert.throws(() => compare(invalid, empty), /before/);
    assert.throws(() => compare(empty, invalid), /after/);
  }
});

test('strict numeric ranges and registry-wide budget validation, even if OSS is disabled', () => {
  for (const invalid of [-0.2, 1.1, null, '0.1', false, NaN, Infinity]) {
    assert.throws(() => compare(empty, one({}, invalid)), /ossShare/);
    for (const field of ['emission_share', 'issue_discovery_share', 'maintainer_cut']) {
      assert.throws(() => compare(one({ [field]: invalid }), empty), new RegExp(field));
    }
  }
  const oversubscribed = one({}, 0);
  oversubscribed.repositories['org/second'] = { emission_share: 0.01 };
  assert.throws(() => compare(empty, oversubscribed), /total emission_share/);
});

test('reject malformed labels, eligibility and scoring settings with field context', () => {
  for (const override of [
    { label_multipliers: [] }, { label_multipliers: { ' ': 1 } }, { label_multipliers: { tag: -1 } },
    { default_label_multiplier: '1' }, { additional_acceptable_branches: [null] },
    { fixed_base_score: 101 }, { trusted_label_pipeline: 0 },
    { eligibility: false }, { eligibility: { min_credibility: 2 } },
    { eligibility: { min_valid_merged_prs: 0.1 } }, { eligibility: { min_mrege: 2 } },
    { scoring: { pr_lookback_days: 91 } }, { scoring: { time_decay: { sigmoid_steepness: 0 } } },
  ]) {
    assert.throws(() => compare(empty, one(override)), new RegExp(Object.keys(override)[0]));
  }
});

test('classic script installs the same calculator without CommonJS or a network', () => {
  const context = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../registry.js'), 'utf8'), context);
  assert.equal(context.TempoRegistry.compare(empty, one()).added, 1);
});
