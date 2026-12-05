# Release notes

When a pull request raises the version in `plugins/beaket/.claude-plugin/plugin.json`, add `v<version>.md` here with what changed since the last release (a `### Changes since …` heading and its lines). After the merge, `.github/workflows/release.yml` makes the tag `v<version>` and its release; the install lines and the client's SHA-256 above the changes are written by `tools/release.mjs`, from the code at the tag. Without a file here, the release lists the merged pull requests instead.

A file added after the release does not change it; edit the release on GitHub.
