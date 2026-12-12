# Tempo Diff

**Compare two Bittensor snapshots before you commit work or ship a change.** Check how much of Gittensor's miner pool is allocated to open source contributors, or follow a hotkey across two blocks even when its UID changes.

[Open the app](https://tomeido.github.io/tempo-diff/) · [Watch the 51-second demo](https://tomeido.github.io/tempo-diff/demo.html) · [Take the walkthrough](https://tomeido.github.io/tempo-diff/?tour=1) · [Methods](METHODS.md) · [Pitch](PITCH.md) · [GitHub](https://github.com/tomeido/tempo-diff)

## Try the two examples

1. Open **SN74 policy**. In the [historical comparison](examples/NOTICE.md), the open source share rises from 70% to 100% of the miner pool. The registry loses all three repositories. The share configured for contributors falls from **19.25% to 0%**. Use **Check GitHub** to read the latest public `main` revision.
2. Switch to **Metagraph**. In this synthetic example, the emission total stays flat while the largest UID's share grows from **47% to 84%**. Search for `willow` to follow its move from UID 1 to UID 3. Counting by slot alone would miss that the same hotkey stayed on the subnet.

The views answer separate questions. A source revision shows configured allocations. A metagraph records combined miner and validator emissions at one block. Neither establishes a particular contributor's eligibility or payment.

## Run locally

Clone the [repository](https://github.com/tomeido/tempo-diff) or download and extract its ZIP. Open `index.html` in a modern browser. The examples and **Import pair** work offline. Select the older and newer JSON files in the matching view, then choose **Compare**. Imported files stay in the browser tab.

The command line uses Node.js 20 or later and its built-in modules. No package installation, wallet or token is required.

```sh
git clone https://github.com/tomeido/tempo-diff.git
cd tempo-diff
node cli.js registry examples/registry-before.json examples/registry-after.json
node cli.js graph examples/graph-before.json examples/graph-after.json --json
```

### Capture SN74 policy

```sh
node cli.js capture main > current.json
node cli.js registry examples/registry-before.json current.json --check
```

`capture` accepts `main` (default), `test` or a full 40-character Git commit SHA. It pins both Gittensor source files to one commit and reads the configuration without executing Python. Use the resulting JSON as a baseline for your next check. A failed request or an unsupported source format stops the capture. Keep your last good baseline until the new capture succeeds.

Only `capture` and the app's **Check GitHub** action request upstream data. Local comparisons work independently of GitHub availability.

### Compare two blocks

With [Bittensor's v11 CLI](https://www.bittensor.com/docs/query/metagraph), run the first query and wait for a later block before running the second. For a comparison across scoring rounds, check that `last_step` advanced. Use the same network and subnet for both queries.

```sh
btcli query metagraph --netuid 74 --network finney --json > before.json
# Wait for a later block.
btcli query metagraph --netuid 74 --network finney --json > after.json
node cli.js graph before.json after.json
```

The comparator matches the `hotkeys` and `emission` arrays by UID within each file, then matches hotkeys across files. It checks the block order, `netuid` and any supplied `network` and `network_registered_at` metadata. Raw exports can omit the network name. Keep track of the endpoint when saving them.

### Use in CI

To watch one repository even when the rest of the pool stays funded, pass `--repo=owner/name`. The name matches case-insensitively. With `--check`, a missing or zero-share target returns exit 2. The optional JSON output includes a `target` record alongside the full comparison.

```sh
node cli.js registry examples/registry-before.json examples/registry-after.json --repo=gittensor-ai-lab/sparkinfer --check
```

For a metagraph, `--hotkey=KEY` follows one exact, case-sensitive hotkey across UID changes. The report includes its previous and current UID and emission. In the example, `willow` moves from UID 1 to 3 and still has positive emission, so the check passes. Try `--hotkey=walnut` to see a check exit 2 while other UIDs still have positive emission.

```sh
node cli.js graph examples/graph-before.json examples/graph-after.json --hotkey=willow --check
```

Add `--json` to either comparison for a machine-readable report. Emission amounts are decimal strings in base units to preserve integer precision. Add `--check` for a nonzero exit when the **after** snapshot meets either condition below, even if the **before** snapshot already did.

| Exit | Meaning |
| --- | --- |
| 0 | The command succeeded and any requested check passed. |
| 1 | An argument, file, snapshot or upstream request failed. |
| 2 | With `--check`, the watched target is missing, has zero contributor share or has zero emission. Without a target, the registry has zero contributor share or the metagraph has no positive emissions. |

To verify the code and the bundled examples, run the following from the repository root.

```sh
node --test
node build-examples.js --check
```

See [Methods and limitations](METHODS.md) for the calculation details. After changing an example, run `node build-examples.js` to refresh the offline browser data.

## Origin and license

Tempo Diff is a new project by [tomeido](https://github.com/tomeido) built during the [2026 Bittensor Global Hackathon](https://www.hackquest.io/hackathons/2026-Bittensor-Global-Hackathon) for **Track 2 · Developer Tools & Infrastructure**. OpenAI Codex assisted with implementation, tests and documentation. The historical SN74 configurations come from Gittensor. The metagraph examples are synthetic.

[MIT license](LICENSE) · [Upstream data, revisions and license](examples/NOTICE.md)
