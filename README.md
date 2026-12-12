# Beaket plugins

Claude Code plugins by Beaket.

## beaket
Your AI coding agent makes choices you never asked about: what it stores, what it sends, what customers see, what it costs to run. Beaket has Claude Code ask you before it builds what is hard to undo, and at the end of the work shows you, in one box, what it still chose alone. Your answers become a decision record in your repository, in the same pull request as the change, and the next session reads them before it works.

It needs no account and connects to no server. Records are plain markdown files your team reviews and merges like code.

### Install
In Claude Code 2.1.275 or later:
```
/plugin install beaket --marketplace beaket/plugins
```
In earlier versions, `/plugin marketplace add beaket/plugins`, then `/plugin install beaket@beaket`.

### Turn it on in a repository
Beaket is on in a repository that already keeps Beaket's decision records, or has a `decisions/` folder at its root:
```
mkdir decisions && touch decisions/.gitkeep
```
Commit it, so every teammate's Beaket is on too. To try it on your machine only, ask Claude Code to turn Beaket on here. A repository with neither hears nothing from the plugin.

Then work as usual. When Claude must choose something hard to undo, it puts the choice to you as a card first. When the work is done, before the pull request, it shows what it chose alone; you keep, change or hand each choice to the team, and the record goes in the pull request with a short summary at the top of its description.

### What leaves your machine
Nothing goes to Beaket unless you make or join a team. What Claude reads goes to the model, as in any Claude Code session. Checking what a record rests on runs `claude -p` on your own Claude plan. Line by line: [plugins/beaket/README.md](plugins/beaket/README.md).

### More in the plugin
- **A check before the merge.** `gate` holds a pull request back in CI when it changes a database's structure or starts calling an outside service and no record says who chose it.
- **decision-brief.** Name a decision you must make, and it reads what your team wrote about it in Slack, Jira, Confluence, Notion, Google Meet notes and GitHub, through the connectors your Claude Code already has, and gives you one page, each line linked to its source.
- **Team sharing (beta, off by default).** Share records with your team end-to-end encrypted, on Beaket's beta server: Beaket keeps them but cannot read them. Ask Claude to make a Beaket team, then to invite each teammate.

Details: [plugins/beaket/README.md](plugins/beaket/README.md). License: Apache-2.0.
