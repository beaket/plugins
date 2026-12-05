#!/usr/bin/env node
// Make a release when the plugin's version goes up, for .github/workflows/release.yml. The version is the one in
// plugins/beaket/.claude-plugin/plugin.json; its tag is v<version> and points at the commit that set that version, so
// that a tag made later (a release that waited for this workflow, or a run after other merges) names the same code
// as one made at once. A tag that already exists is never touched.
//
//   node tools/release.mjs plan                          → version=, tag=, sha=, exists= lines (for $GITHUB_OUTPUT)
//   node tools/release.mjs notes <tag> [--changes <ref>]   → the release's body, from the checkout at the tag's commit;
//                                                           its changes from release-notes/<tag>.md at <ref>, if there
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// The repository is the one the script runs in, so that the workflow can run this copy in a checkout of an older commit.
const root = process.cwd();
const manifest = "plugins/beaket/.claude-plugin/plugin.json";
const git = (...a) => execFileSync("git", a, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const tryGit = (...a) => {
  try {
    return git(...a);
  } catch {
    return null;
  }
};
const versionAt = (ref) => {
  const text = tryGit("show", `${ref}:${manifest}`);
  if (text == null) return null;
  try {
    return JSON.parse(text).version ?? null;
  } catch {
    return null;
  }
};

function plan() {
  const version = JSON.parse(readFileSync(join(root, manifest), "utf8")).version;
  if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version ?? "")) throw new Error(`${manifest}: "${version}" is not a version`);
  const tag = `v${version}`;
  const exists = tryGit("ls-remote", "--exit-code", "--tags", "origin", `refs/tags/${tag}`) != null;
  // The newest commit whose manifest holds this version and whose first parent's does not.
  let sha = null;
  for (const c of git("log", "--first-parent", "--format=%H", "HEAD", "--", manifest).split("\n").filter(Boolean)) {
    if (versionAt(c) !== version) break;
    sha = c;
    if (versionAt(`${c}^`) !== version) break;
  }
  if (!sha) throw new Error(`no commit sets ${version}; is the history fetched in full?`);
  for (const [k, v] of Object.entries({ version, tag, sha, exists })) console.log(`${k}=${v}`);
}

function notes(tag, changesRef) {
  if (!/^v\d/.test(tag ?? "")) throw new Error("usage: notes <tag> [--changes <ref>]");
  const version = tag.slice(1);
  const script = readFileSync(join(root, "plugins", "beaket", "bin", "beaket.mjs"));
  const hash = createHash("sha256").update(script).digest("hex");
  const changes = changesRef ? tryGit("show", `${changesRef}:release-notes/${tag}.md`) : null;
  const ref = `[{"source": "github", "repo": "beaket/plugins", "ref": "${tag}"}]`;
  const out = [
    `## beaket ${version}`,
    "",
    "Install this release pinned:",
    "```",
    `/plugin marketplace add beaket/plugins#${tag}`,
    "/plugin install beaket@beaket",
    "```",
    `Organizations can allow only this ref in managed settings: \`strictKnownMarketplaces: ${ref}\`.`,
    "",
    "### The client",
    "`plugins/beaket/bin/beaket.mjs` and its four copies under `plugins/beaket/skills/*/scripts/`:",
    "",
    `SHA-256 \`${hash}\``,
    "",
    "Check yours with `node plugins/beaket/bin/beaket.mjs verify`. It prints this hash and whether every copy is the same. The script has no dependencies.",
  ];
  if (changes) out.push("", changes.replace(/^\s+|\s+$/g, ""));
  console.log(out.join("\n"));
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === "plan") plan();
else if (cmd === "notes") notes(rest[0], rest[1] === "--changes" ? rest[2] : null);
else {
  console.error("usage: node tools/release.mjs plan | notes <tag> [--changes <ref>]");
  process.exit(2);
}
