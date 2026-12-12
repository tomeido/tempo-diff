#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const registry = require('./registry.js');
const graph = require('./graph.js');
const { capture } = require('./capture.js');

const usage = `Tempo Diff | Bittensor reward snapshots

  node cli.js registry BEFORE.json AFTER.json [--repo=OWNER/NAME] [--json] [--check]
  node cli.js graph    BEFORE.json AFTER.json [--hotkey=KEY] [--json] [--check]
  node cli.js capture  [main|test|COMMIT_SHA] > snapshot.json

Only capture uses the network. It reads public SN74 source files from GitHub.
--check exits 2 for zero configured contributor share or no positive UID
emissions in AFTER. Use --repo to watch one repository or --hotkey to watch
one exact, case-sensitive hotkey. Missing targets also trigger --check.
Invalid inputs and failed captures exit 1.`;

function parse(text, name) {
  try {
    return JSON.parse(text.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(`${name} is not valid JSON.`);
  }
}

function read(file) {
  const bytes = fs.readFileSync(file);
  // Windows PowerShell 5.1 writes redirected command output as UTF-16LE.
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8';
  return parse(new TextDecoder(encoding, { fatal: true }).decode(bytes), file);
}

function percent(share) {
  return Number((share * 100).toPrecision(8)) + '%';
}

function summary(mode, result) {
  const { before: a, after: b } = result;
  if (mode === 'registry') {
    return [
      'SN74 | Configured shares of the miner pool',
      `Repositories  ${a.count} -> ${b.count}  (+${result.added} -${result.removed}, ${result.changed} changed)`,
      `Contributors  ${percent(a.contributor)} -> ${percent(b.contributor)}`,
      `Maintainers   ${percent(a.maintainer)} -> ${percent(b.maintainer)}`,
      `Unallocated   ${percent(a.unallocated)} -> ${percent(b.unallocated)}`,
      `Compute       ${percent(a.compute)} -> ${percent(b.compute)}`,
      ...(result.target ? [
        `Watched       ${result.target.name} (${result.target.status})`,
        `Target share  ${percent(result.target.before?.contributor ?? 0)} -> ${percent(result.target.after?.contributor ?? 0)}`,
      ] : []),
      ...result.rows.filter(row => row.status !== 'unchanged').map(row => `${row.status}  ${row.name}`),
      b.contributor === 0 ? 'No configured OSS contributor allocation.' : 'Actual rewards depend on eligibility and scoring.',
    ].join('\n');
  }
  return [
    `SN${result.netuid} | Blocks ${a.block} -> ${b.block}`,
    `Positive UIDs  ${a.positive}/${a.count} -> ${b.positive}/${b.count}`,
    `Emission sum   ${a.total} -> ${b.total} (base units)`,
    `Largest share  ${percent(a.topShare)} -> ${percent(b.topShare)}`,
    `Hotkeys        +${result.joined} -${result.departed}, ${result.moved} moved, ${result.reused} UIDs reused`,
    ...(result.target ? [
      `Watched        ${result.target.hotkey} (${result.target.status})`,
      `UID            ${result.target.prevUid ?? '-'} -> ${result.target.uid ?? '-'}`,
      `Emission       ${result.target.before ?? '-'} -> ${result.target.after ?? '-'} (base units)`,
    ] : []),
    'Emission includes validator and miner activity. It does not prove receipt of payment.',
  ].join('\n');
}

function watchTarget(mode, flags) {
  const targets = flags.filter(flag => flag !== '--check' && flag !== '--json');
  if (!targets.length) return;
  const prefix = mode === 'graph' ? '--hotkey=' : '--repo=';
  if (targets.length !== 1 || !targets[0].startsWith(prefix)) throw new Error(usage);
  const value = targets[0].slice(prefix.length);
  if (mode === 'graph') {
    if (!value || value !== value.trim() || /[\x00-\x1f\x7f]/.test(value)) throw new Error(usage);
    return value;
  }
  const name = value.toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]*\/[a-z0-9._-]+$/.test(name) || /\/(?:\.|\.\.)$/.test(name)) {
    throw new Error(usage);
  }
  return name;
}

async function main([mode, ...args], write = console.log, request = fetch) {
  if (mode === '--help' || mode === '-h') {
    write(usage);
    return 0;
  }
  if (mode === 'capture' && args.length <= 1) {
    write(JSON.stringify(await capture(args[0], request), null, 2));
    return 0;
  }
  const files = args.filter(arg => !arg.startsWith('--'));
  const flags = args.filter(arg => arg.startsWith('--'));
  if (!['graph', 'registry'].includes(mode) || files.length !== 2) throw new Error(usage);
  const target = watchTarget(mode, flags);
  const engine = mode === 'graph' ? graph : registry;
  const result = engine.compare(read(files[0]), read(files[1]));
  let empty = mode === 'graph' ? result.after.positive === 0 : result.after.contributor === 0;
  if (target && mode === 'graph') {
    result.target = result.rows.find(row => row.hotkey === target) ??
      { hotkey: target, status: 'absent', prevUid: null, uid: null, before: null, after: null };
    empty = result.target.after === null || result.target.after === '0';
  } else if (target) {
    result.target = result.rows.find(row => row.name === target) ??
      { name: target, status: 'absent', before: null, after: null };
    empty = !result.target.after?.contributor;
  }
  write(flags.includes('--json') ? JSON.stringify(result, null, 2) : summary(mode, result));
  return flags.includes('--check') && empty ? 2 : 0;
}

if (require.main === module) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code; }).catch(error => {
    console.error('tempo-diff:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { main, capture };
