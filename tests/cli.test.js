'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { main, capture } = require('../cli.js');

const sha = '884ce1785f802f384b1f13a9df87ba29d9cbe821';
const source = 'https://raw.githubusercontent.com/entrius/gittensor/' + sha + '/gittensor';
const constants = 'OSS_EMISSION_SHARE = 0.7  # remainder goes to compute\r\n';
const repositories = { 'a/b': { emission_share: 0.5, maintainer_cut: 0.4 } };

function mock(...responses) {
  const urls = [];
  async function request(url, options) {
    urls.push(url);
    assert.equal(options.redirect, 'error');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.equal(options.mode, 'cors');
    assert.equal(options.body, undefined);
    assert.ok(options.signal instanceof AbortSignal);
    if (options.headers) assert.deepEqual(Object.keys(options.headers), ['User-Agent']);
    if (!responses.length) throw new Error('Unexpected request');
    const value = responses.shift();
    if (typeof value === 'number') return new Response(null, { status: value });
    return new Response(typeof value === 'string' ? value : JSON.stringify(value));
  }
  return { urls, request };
}

test('capture resolves the default branch once and pins both files', async () => {
  const { request, urls } = mock({ sha }, constants, repositories);
  const output = [];
  assert.equal(await main(['capture'], value => output.push(value), request), 0);
  assert.deepEqual(JSON.parse(output.join('')), { ossShare: 0.7, repositories, revision: sha });
  assert.deepEqual(urls, [
    'https://api.github.com/repos/entrius/gittensor/commits/main',
    source + '/constants.py', source + '/validator/weights/master_repositories.json',
  ]);
});

test('browser exports capture and fetches only on request with no custom headers', async () => {
  const { request, urls } = mock({ sha }, constants, repositories);
  const context = vm.createContext({
    AbortSignal,
    fetch(url, options) {
      assert.equal(options.headers, undefined);
      return request(url, options);
    },
  });
  for (const name of ['registry.js', 'capture.js']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', name), 'utf8'), context);
  }
  assert.deepEqual(urls, []);
  const result = await context.TempoCapture.capture('main');
  assert.deepEqual(JSON.parse(JSON.stringify(result)), { ossShare: 0.7, repositories, revision: sha });
  assert.deepEqual(urls, [
    'https://api.github.com/repos/entrius/gittensor/commits/main',
    source + '/constants.py', source + '/validator/weights/master_repositories.json',
  ]);
});

test('capture accepts a pinned SHA or test branch and preserves an empty registry', async () => {
  const pinned = mock('OSS_EMISSION_SHARE = 1.0', {});
  assert.deepEqual(await capture(sha, pinned.request), { ossShare: 1, repositories: {}, revision: sha });
  assert.equal(pinned.urls.length, 2);
  const branch = mock({ sha }, constants, {});
  await capture('test', branch.request);
  assert.match(branch.urls[0], /\/commits\/test$/);
});

test('capture fails on invalid refs, failed responses and unsupported source changes', async () => {
  const { urls, request } = mock();
  await assert.rejects(capture('main/other', request), /SHA/);
  assert.deepEqual(urls, []);
  await assert.rejects(capture('main', mock({ sha: '../bad' }).request), /SHA/);
  await assert.rejects(capture('main', mock(403).request), /HTTP 403/);
  await assert.rejects(capture(sha, mock(constants, 404).request), /HTTP 404/);
  await assert.rejects(capture(sha, mock(constants, 'bad').request), /valid JSON/);
  await assert.rejects(capture(sha, mock(constants, { 'a/b': {} }).request), /emission_share/);
  await assert.rejects(capture(sha, mock('OSS_EMISSION_SHARE = 2', {}).request), /ossShare/);
  for (const code of ['# ' + constants, constants + constants, 'OSS_EMISSION_SHARE = 1 / 2']) {
    await assert.rejects(capture(sha, mock(code).request), /literal/);
  }
});

function files(t, before, after) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tempo-diff-'));
  const filenames = [path.join(dir, 'before.json'), path.join(dir, 'after.json')];
  t.after(() => {
    for (const file of filenames) fs.rmSync(file, { force: true });
    fs.rmdirSync(dir);
  });
  fs.writeFileSync(filenames[0], JSON.stringify(before));
  fs.writeFileSync(filenames[1], '\uFEFF' + JSON.stringify(after), 'utf16le');
  return filenames;
}

function cli(...args) {
  const result = spawnSync(process.execPath, [path.resolve(__dirname, '../cli.js'), ...args], { encoding: 'utf8' });
  assert.ifError(result.error);
  return result;
}

test('registry check returns 2 after closure, 0 on recovery and 0 by default', t => {
  const [a, b] = files(t, { ossShare: 0.7, repositories }, { ossShare: 1, repositories: {} });
  const check = cli('registry', a, b, '--check', '--json');
  assert.equal(check.status, 2, check.stderr);
  const result = JSON.parse(check.stdout);
  assert.equal(result.before.contributor, 0.21);
  assert.equal(result.after.contributor, 0);
  assert.equal(result.rows[0].status, 'removed');
  const report = cli('registry', a, b);
  assert.equal(report.status, 0);
  assert.match(report.stdout, /21% -> 0%/);
  assert.equal(cli('registry', b, a, '--check').status, 0);
  assert.equal(cli('registry', b, b, '--check').status, 2);
});

test('target can disappear while the rest of the registry remains funded', t => {
  const [a, b] = files(t, { ossShare: 1, repositories }, {
    ossShare: 1, repositories: { 'alt/repo': { emission_share: 1 } }
  });
  assert.equal(cli('registry', a, b, '--check').status, 0);
  const result = cli('registry', a, b, '--repo=A/B', '--json', '--check');
  assert.equal(result.status, 2);
  assert.equal(JSON.parse(result.stdout).target.status, 'removed');
  assert.equal(cli('registry', a, b, '--repo=alt/repo', '--check').status, 0);
  const missing = cli('registry', a, b, '--repo=other/project', '--check');
  assert.equal(missing.status, 2);
  assert.match(missing.stdout, /absent/);
});

test('reject malformed, repeated and out-of-scope target options', async () => {
  for (const args of [['registry','--repo='], ['registry','--repo=../repo'],
    ['registry','--repo=x/y','--repo=x/y'], ['graph','--repo=a/b'],
    ['registry','--hotkey=A'], ['graph','--hotkey='], ['graph','--hotkey= A'],
    ['graph','--hotkey=A\nB'], ['graph','--hotkey=A','--hotkey=B']]) {
    await assert.rejects(main([...args, 'a', 'b']), /Tempo Diff/);
  }
});

test('a watched hotkey follows UID moves with exact case and decimal amounts', t => {
  const max = '18446744073709551615';
  const [a, b] = files(t,
    { netuid: 74, block: 1, hotkeys: ['A', 'a'], emission: [4, 2] },
    { netuid: 74, block: 2, hotkeys: ['a', 'A'], emission: [0, max] });
  const positive = cli('graph', a, b, '--hotkey=A', '--json', '--check');
  assert.equal(positive.status, 0, positive.stderr);
  const result = JSON.parse(positive.stdout);
  assert.equal(result.rows.length, 2);
  assert.deepEqual(result.target, {
    uid: 1, hotkey: 'A', prevUid: 0, before: '4', after: max, status: 'moved',
  });
  const zero = cli('graph', a, b, '--hotkey=a', '--check');
  assert.equal(zero.status, 2, zero.stderr);
  assert.match(zero.stdout, /a \(moved\)/);
  assert.match(zero.stdout, /UID\s+1 -> 0/);
  assert.match(zero.stdout, /Emission\s+2 -> 0/);
  assert.equal(cli('graph', a, b, '--hotkey=a').status, 0);
});

test('a positive replacement at the same UID cannot satisfy a departed hotkey check', t => {
  const [a, b] = files(t,
    { netuid: 74, block: 1, hotkeys: ['old'], emission: [1] },
    { netuid: 74, block: 2, hotkeys: ['new'], emission: [5] });
  const unscoped = cli('graph', a, b, '--json', '--check');
  assert.equal(unscoped.status, 0);
  assert.equal(Object.hasOwn(JSON.parse(unscoped.stdout), 'target'), false);
  assert.equal(cli('graph', a, b, '--hotkey=new', '--check').status, 0);
  for (const [hotkey, status, before] of [['old', 'departed', '1'], ['other', 'absent', null]]) {
    const check = cli('graph', a, b, '--hotkey=' + hotkey, '--check', '--json');
    assert.equal(check.status, 2, check.stderr);
    assert.deepEqual(JSON.parse(check.stdout).target, {
      uid: null, hotkey, prevUid: before === null ? null : 0, before, after: null, status,
    });
  }
});

test('graph check uses recorded positive UIDs, preserving large amounts as strings', t => {
  const data = { netuid: 74, block: 2, hotkeys: ['a'], emission: ['9007199254740993'] };
  const [a, b] = files(t, data, { ...data, block: 3, emission: [0] });
  const check = cli('graph', '--check', a, b);
  assert.equal(check.status, 2, check.stderr);
  assert.match(check.stdout, /9007199254740993 -> 0/);
  fs.writeFileSync(b, JSON.stringify({ ...data, block: 3 }));
  const result = cli('graph', a, b, '--json', '--check');
  assert.equal(result.status, 0);
  assert.equal(JSON.parse(result.stdout).after.positive, 1);
});

test('malformed inputs and unknown flags return 1 without a partial report', t => {
  const [a, b] = files(t, {}, {});
  fs.writeFileSync(b, 'invalid');
  for (const result of [cli('graph', a, b), cli('registry', a, b, '--typo'), cli('graph', a, a)]) {
    assert.equal(result.status, 1);
    assert.equal(result.stdout, '');
    assert.match(result.stderr, /tempo-diff:/);
  }
});
