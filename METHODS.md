# How Tempo Diff reads rewards

Use `registry` to check where SN74 routes its miner pool. Use `graph` to compare the emission values recorded for UIDs on one subnet. Both comparisons run offline and accept two local JSON files. Neither can confirm a wallet payment.

## Registry · What can a contributor earn a share of?

```sh
node cli.js registry examples/registry-before.json examples/registry-after.json --json
```

Each snapshot pairs the numeric `ossShare` from [Gittensor's constants](https://github.com/entrius/gittensor/blob/884ce1785f802f384b1f13a9df87ba29d9cbe821/gittensor/constants.py#L155-L158) with a `repositories` object keyed by `owner/repository`. Keep both from the same revision. An empty object is a valid registry. A missing object fails validation.

| Quantity | Fraction of the total miner pool |
| --- | --- |
| Repository allocation | `ossShare × emission_share` |
| Maintainer allocation | `allocation × min(maintainer_cut, 0.5)` |
| Contributor allocation | Repository allocation less the maintainer allocation |
| Unallocated OSS | `ossShare` less all repository allocations |
| Compute | `1 − ossShare` |

The [historical example](examples/NOTICE.md) has three repositories with a combined 50% share of a 70% OSS pool. The 35% allocated to repositories splits into 19.25% for contributors and 15.75% for maintainers. [Gittensor PR #1839](https://github.com/entrius/gittensor/pull/1839) emptied the registry and set the OSS pool to 100%. Both contributor and compute allocations fell to zero.

These figures assume every configured maintainer cut applies. The [validator](https://github.com/entrius/gittensor/blob/884ce1785f802f384b1f13a9df87ba29d9cbe821/gittensor/validator/emission_allocation.py#L103-L187) takes a cut only for eligible registered maintainers. It redistributes inactive repositories' scoring shares among active repositories. Without active scorers the scoring pool recycles. Unallocated OSS always recycles.

Repository names match case-insensitively. A row changes when its effective allocations, issue fraction, label requirement, positive label patterns or PR thresholds change. `issueShare` is the fraction of the repository's scoring slice reserved for issue discovery, defaulting to 50%. A zero default label multiplier sets `labelRequired`. [Default PR thresholds](https://github.com/entrius/gittensor/blob/884ce1785f802f384b1f13a9df87ba29d9cbe821/gittensor/constants.py#L127-L128) are three merges and 80% credibility. The comparison skips individual eligibility checks and changes to multiplier magnitudes that preserve the same positive patterns.

### Refreshing SN74

```sh
node cli.js capture main > current.json
node cli.js registry examples/registry-before.json current.json --check
```

The CLI's `capture` command and the browser's **Check GitHub** button use the same reader. It resolves a branch once or accepts a full commit SHA from the CLI. It reads a literal `OSS_EMISSION_SHARE` assignment and the registry at that revision, then records the SHA. No Python runs. A commit documents source policy. Validators may run a different release.

## Graph · Which hotkeys changed?

```sh
node cli.js graph examples/graph-before.json examples/graph-after.json
```

To collect your own pair, run [btcli v11](https://github.com/RaoFoundation/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/sdk/python/bittensor/reads/subnets.py#L503-L522) twice on the same network and subnet, saving the second result under a different filename at a later block.

```sh
btcli query metagraph --netuid 74 --network finney --json > before.json
```

The [runtime](https://github.com/RaoFoundation/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/pallets/subtensor/src/rpc_info/metagraph.rs#L90-L98) indexes `hotkeys` and `emission` by UID. Tempo Diff matches hotkeys across blocks. A swap counts as two moved hotkeys and two reused UIDs. A missing side appears as `null`, preserving explicit zeroes.

[Emission](https://github.com/RaoFoundation/subtensor/blob/91ecc5cc1ee943ff2c783c0cca64ef49795f0ad8/pallets/subtensor/src/epoch/run_epoch.rs#L475-L567) combines miner and validator activity in raw alpha base units. Subtracting snapshots cannot measure cumulative earnings. Totals use exact integers serialized as decimal strings. The approximate largest share divides the highest value by the sum, returning zero for an all-zero vector. In the synthetic example the sum stays constant while the largest share rises from 47% to 84%.

## Validation and automation

Both modes accept `--json` for row data and `--check` for CI.

Use `--repo=owner/name` in registry mode or `--hotkey=KEY` in graph mode to limit the check to a single target. The JSON report keeps all rows and includes the matching row as `target`. A target missing from both snapshots has status `absent`. Hotkeys match exactly, including case. A departed hotkey has `after: null` even when a replacement occupies its former UID. An explicit zero is `after: "0"`. Both trigger the check.

| Exit | Meaning |
| --- | --- |
| 0 | Completed without a triggered check |
| 1 | Invalid input or capture failure |
| 2 | With `--check`, the second snapshot has zero contributor allocation or zero positive UIDs in the selected scope, including a missing target |

Registry shares must be numeric fractions whose repository sum stays within 1 plus a `1e-9` tolerance. Graphs require matching `netuid`, increasing `block`, unique hotkeys and equal nonempty vector lengths within each file. Include `network` and `network_registered_at` consistently in both files when available. The tool cannot detect a mismatch for a field omitted on both sides. For emission integers above JavaScript's safe range, preserve the original unsigned 64-bit value as a quoted decimal before parsing.
