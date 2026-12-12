# Tempo Diff

**2026 Bittensor Global Hackathon · Track 2 · Developer Tools & Infrastructure**

[Live walkthrough](https://tomeido.github.io/tempo-diff/?tour=1) · [App](https://tomeido.github.io/tempo-diff/) · [Source and setup](https://github.com/tomeido/tempo-diff) · [Methods](METHODS.md)

## Does this repository still have a reward allocation?

An open source developer can spend days fixing a bug before discovering that the subnet has removed the repository from its reward program. Even the headline pool percentage can be misleading. Across two [Gittensor revisions](examples/NOTICE.md), the open source pool grew from 70% to 100% of miner emissions while its registry shrank from three repositories to zero. The configured share available to contributors fell from 19.25% to zero.

Tempo Diff lets a developer reproduce that change in a browser and check the current source before starting work. A maintainer can run the same calculation in CI and flag an empty allocation before release.

## What operators can check

Operators can also import two public Bittensor metagraphs. Tempo Diff tracks hotkeys across UID changes, counts reused slots and measures how concentrated emissions are. In the synthetic walkthrough, total emission stays constant while one UID's share climbs from 47% to 84%. The report gives an operator a specific hotkey and pair of blocks to investigate. It makes no claim about the cause or anyone's earnings.

Both comparisons run locally. A team can review the same evidence using a browser, a terminal or a JSON report without sharing wallet credentials.

## Go-to-market plan

**First users.** Start with open source contributors evaluating SN74 and subnet teams that already archive `btcli` output. A contributor needs a quick policy check. An operator needs repeatable evidence when reviewing a release or investigating a change in distribution.

**Distribution.** Share the reproducible SN74 case through Bittensor developer channels and offer maintainers a copyable CI check. Invite three teams to try the tool on past releases and compare their findings with their existing review process.

**Pilot goals.** Measure time to identify the affected repository or hotkey, false alarms and repeat use. The initial target is for two teams to repeat the comparison independently on their next release.

**Sustainability.** Keep the MIT browser and CLI tools free. If teams need recurring checks, test a paid service for scheduled public captures, retained history and team alerts. Prioritize the next subnet policy integration based on pilot demand and the availability of verifiable source data.

Tempo Diff is a new project by [tomeido](https://github.com/tomeido) built during the event with OpenAI Codex assistance on code, tests and documentation.
