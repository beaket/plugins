#!/usr/bin/env node
// Tests of bin/beaket.mjs without a team (0.25): each runs the script in a new git repository with a decisions/ folder,
// with its config and cache folders in a temporary folder, so that no team of this machine is read and nothing is sent.
//
//   node --test tools/test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const script = join(dirname(fileURLToPath(import.meta.url)), "..", "plugins", "beaket", "bin", "beaket.mjs");

function repo({ decisions = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "beaket-test-"));
  const git = (...a) => execFileSync("git", a, { cwd: dir, encoding: "utf8" });
  git("init", "-q", "-b", "main");
  git("config", "user.name", "박서연");
  git("config", "user.email", "test@example.com");
  if (decisions) {
    mkdirSync(join(dir, "decisions"));
    writeFileSync(join(dir, "decisions", ".gitkeep"), "");
  }
  writeFileSync(join(dir, "README.md"), "x\n");
  git("add", "-A");
  git("commit", "-qm", "init");
  git("checkout", "-qb", "work");
  const run = (args, input) => {
    const r = spawnSync(process.execPath, [script, ...args], {
      cwd: dir,
      input,
      encoding: "utf8",
      env: { ...process.env, BEAKET_CONFIG_DIR: join(dir, ".cfg"), BEAKET_CACHE_DIR: join(dir, ".cache"), BEAKET_NO_CLIPBOARD: "1", CLAUDECODE: "", GITHUB_STEP_SUMMARY: "" },
    });
    return { code: r.status, out: r.stdout, err: r.stderr };
  };
  const records = () => readdirSync(join(dir, "decisions")).filter((f) => f.endsWith(".md"));
  const read = (f) => readFileSync(join(dir, "decisions", f), "utf8");
  return { dir, git, run, records, read };
}

// A change with a data path, a file write, a price and a timeout: three places hard to undo and one default.
function work(r) {
  writeFileSync(join(r.dir, "store.js"), ['const DATA_DIR = process.env.DATA_DIR ?? "./data";', 'fs.writeFileSync(join(DATA_DIR, "orders.json"), body);', "const price = 1200;", "", "", "", "const TIMEOUT_MS = 3000;", ""].join("\n"));
  r.git("add", "-A");
  r.git("commit", "-qm", "store orders");
}

const BUNDLE = `title: 주문을 파일에 저장하기로 했어요
happened: 주문을 서버의 파일에 저장해요. 가격은 1200원이에요.
change: 주문 저장
choice: 주문을 서버 파일에 저장해요
kind: data
keep: 파일
other: 데이터베이스
why: 지금은 주문이 적어요
where: store.js:2
answer: other
note: 나중에 옮기기 싫어요
choice: 가격을 1200원으로 해요
kind: money
keep: 1200원
answer: hand
choice: 기다리는 시간을 3초로 해요
kind: default
keep: 3초
answer: keep
choice: 주문 기록을 남겨요
kind: data
answer: change 기록은 남기지 않아요
choice: 고객에게 확인 메일을 보내요
kind: seen
choice: 외부 결제 서비스를 불러요
kind: outside
`;

const CARD = `title: 주문을 어디에 저장할까요?
happened: 주문을 저장할 곳이 아직 없어요. 지금은 하루에 주문이 열 건쯤이에요.
question: 어디에 저장할까요?
option: 서버의 파일에 저장해요
+ 바로 만들 수 있어요
- 주문이 많아지면 옮겨야 해요
option: 데이터베이스에 저장해요
+ 오래 써도 돼요
- 만드는 데 하루가 더 걸려요
recommend: 서버의 파일에 저장해요
why: 지금은 주문이 적어요
kind: data
`;

test("bundle-record keeps who chose each choice: asked and answered, skipped, not asked, handed", () => {
  const r = repo();
  work(r);
  const out = r.run(["bundle-record", "-"], BUNDLE);
  assert.equal(out.code, 0, out.err);
  const [file] = r.records();
  const text = r.read(file);
  assert.match(file, /^\d{4}-\d{2}-\d{2}-주문을-파일에-저장하기로\.md$/);
  // A long title still makes a short file name.
  assert.ok(file.length <= "2026-12-03-".length + 24 + ".md".length);
  assert.match(text, /^- Decided by: 박서연$/m);
  assert.match(text, /^## 누가 정했나$/m);
  // Hardest to undo first, as the bundle asks them: data, data, money, seen; then outside, in the second bundle.
  const trail = text.split("## 누가 정했나\n")[1].trim().split("\n");
  assert.deepEqual(trail, [
    "- person · bundle · data · changed · 주문을 서버 파일에 저장해요",
    "- person · bundle · data · changed · 주문 기록을 남겨요",
    "- handed · bundle · money · handed · 가격을 1200원으로 해요",
    "- ai · bundle · seen · skipped · 고객에게 확인 메일을 보내요",
    "- ai · bundle · outside · skipped · 외부 결제 서비스를 불러요",
    "- person · bundle · default · kept · 기다리는 시간을 3초로 해요",
  ]);
  assert.match(text, /^- 주문을 서버 파일에 저장해요: 데이터베이스\(으\)로 바꿔요$/m);
  assert.match(text, /^- 주문 기록을 남겨요: 바꿔요: 기록은 남기지 않아요$/m);
  assert.match(text, /^## 아직 안 정한 것\n- 가격을 1200원으로 해요$/m);
  assert.match(text, /^- 주문을 서버 파일에 저장해요: 나중에 옮기기 싫어요$/m);
  assert.doesNotMatch(text, /store\.js/, "no file name in the record");
  assert.doesNotMatch(text, /은\(는\)/, "no particle right after a name");
  assert.match(out.out, /hard to undo: 5 choice\(s\): the person 2, the AI alone 2, handed to the team 1 \(40% /);
});

test("bundle draws the same answered input it is given for bundle-record", () => {
  const r = repo();
  const out = r.run(["bundle", "-", "--ask"], BUNDLE);
  assert.equal(out.code, 0, out.err);
  const json = JSON.parse(out.out);
  assert.equal(json.questions.length, 4);
  assert.match(json.card, /답하면 저장소의 결정 기록으로 남아요/);
});

// Six choices hard to undo and two defaults: four in the first bundle, the other two hard ones in a second.
const MANY = `title: 주문 처리를 바꾸기로 했어요
change: 주문 처리
${["data", "data", "money", "seen", "outside", "schema"].map((k, i) => `choice: 선택 ${i + 1}\nkind: ${k}\nkeep: 이대로`).join("\n")}
choice: 기다리는 시간을 3초로 해요
kind: default
choice: 다시 시도는 5번까지 해요
kind: default
`;

test("a second bundle asks the choices hard to undo past the first four; defaults past them are not asked", () => {
  const r = repo();
  const first = JSON.parse(r.run(["bundle", "-", "--ask"], MANY).out);
  assert.equal(first.questions.length, 4);
  assert.equal(first.nextRound, 2);
  assert.equal(first.rounds, 2);
  assert.match(first.card, /되돌리기 어려운 2개가 더 있어요/);
  assert.match(first.questions[3].question, /^4\. 선택 3/);
  const second = JSON.parse(r.run(["bundle", "-", "--ask", "--round", "2"], MANY).out);
  assert.equal(second.nextRound, undefined);
  assert.deepEqual(second.questions.map((q) => q.question.split("\n")[0]), ["5. 선택 4", "6. 선택 5"]);
  assert.match(second.card, /2번째 묶음이에요/);
  assert.match(second.card, /나머지 2개는 AI가 정한 대로 두었어요/);
  assert.match(r.run(["bundle", "-", "--ask", "--round", "3"], MANY).err, /2 round\(s\)/);
  // Plain drawing takes --round too, with the file as its source.
  writeFileSync(join(r.dir, "many.txt"), MANY);
  assert.match(r.run(["bundle", "many.txt", "--round", "2"]).out, /5\s+선택 4/);
  // A bundle of four or fewer is one round, as before.
  assert.equal(JSON.parse(r.run(["bundle", "-", "--ask"], CARDLESS4).out).nextRound, undefined);

  // Every choice answered keep but the fifth, asked in the second bundle and not answered.
  const answered = MANY.replace(/(choice: 선택 (\d)\nkind: \w+\nkeep: 이대로)/g, (all, _, n) => (n === "5" ? all : `${all}\nanswer: keep`));
  assert.equal(r.run(["bundle-record", "-"], answered).code, 0);
  // No note: the reason line names who chose with no particle right after the name.
  assert.match(r.read(r.records()[0]), /^## 왜\n이유는 따로 말하지 않았어요 \(고른 사람: 박서연\)\.$/m);
  const trail = r.read(r.records()[0]).split("## 누가 정했나\n")[1].trim().split("\n");
  assert.deepEqual(trail.slice(4), [
    "- person · bundle · seen · kept · 선택 4",
    "- ai · bundle · outside · skipped · 선택 5",
    "- ai · bundle · default · not asked · 기다리는 시간을 3초로 해요",
    "- ai · bundle · default · not asked · 다시 시도는 5번까지 해요",
  ]);
  assert.match(r.run(["bundle-rule"]).out, /--round/);

  // "answer: none" on a choice never asked, as a real session wrote it, is the same as no answer line.
  const withNone = answered.replace("kind: default\n", "kind: default\nanswer: none\n");
  const other = repo();
  assert.equal(other.run(["bundle-record", "-"], withNone).code, 0);
  assert.match(other.read(other.records()[0]), /^- ai · bundle · default · not asked · 기다리는 시간을 3초로 해요$/m);
});

const CARDLESS4 = `change: 작은 변경
choice: 하나
kind: data
choice: 둘
kind: money
choice: 셋
kind: default
`;

test("a long title makes a short file name, with the date", () => {
  const r = repo();
  const long = BUNDLE.replace(/^title: .*$/m, "title: 주문 핵심 흐름을 메모리 저장, 원 단위 정수 금액, 배송 전 취소로 만들기로 했어요");
  assert.equal(r.run(["bundle-record", "-"], long).code, 0);
  assert.match(r.records()[0], /^\d{4}-\d{2}-\d{2}-주문-핵심-흐름을\.md$/);
  // The same words again the same day get -2, not the first file.
  assert.equal(r.run(["bundle-record", "-"], long).code, 0);
  assert.ok(r.records().some((f) => /-주문-핵심-흐름을-2\.md$/.test(f)));
});

test("bundle-record refuses what it cannot keep", () => {
  const r = repo();
  assert.match(r.run(["bundle-record", "-"], BUNDLE.replace(/^title: .*\n/, "")).err, /title:/);
  assert.match(r.run(["bundle-record", "-"], BUNDLE.replace("answer: other", "answer: maybe")).err, /not one of keep, other/);
  assert.match(r.run(["bundle-record", "-"], BUNDLE.replace("answer: change 기록은 남기지 않아요", "answer: change")).err, /needs how/);
  assert.match(r.run(["bundle-record", "-"], "title: 아무것도\nchange: 없음\n").err, /Beaket-Choices: none/);
  assert.equal(r.records().length, 0);
  const none = repo({ decisions: false });
  assert.notEqual(none.run(["bundle-record", "-"], BUNDLE).code, 0);
});

test("a card's record and a handed card get their Who chose line", () => {
  const r = repo();
  assert.equal(r.run(["card", "-", "--ask"], CARD).code, 0);
  assert.match(r.run(["card", "-"], CARD.replace("kind: data", "kind: weather")).err, /kind: one of/);
  writeFileSync(join(r.dir, "decisions", "2026-12-07-주문은-파일에.md"), "# 주문은 서버의 파일에 저장하기로 했어요\n\n- Date: 2026-12-07\n- Status: decided\n");
  const t = r.run(["trail", join(r.dir, "decisions", "2026-12-07-주문은-파일에.md"), "card", "data"]);
  assert.equal(t.code, 0, t.err);
  r.run(["trail", join(r.dir, "decisions", "2026-12-07-주문은-파일에.md"), "card", "data"]);
  assert.equal(r.read("2026-12-07-주문은-파일에.md").match(/person · card · data · chose · 주문은 서버의 파일에 저장하기로 했어요/g).length, 1, "trail is not written twice");
  const h = r.run(["hand", "-"], CARD);
  assert.equal(h.code, 0, h.err);
  const handed = r.records().find((f) => f.includes("어디에-저장할까요"));
  assert.match(r.read(handed), /^- handed · card · data · handed · 주문을 어디에 저장할까요\?$/m);
});

test("tally counts hard-to-undo choices by who, within dates", () => {
  const r = repo();
  r.run(["bundle-record", "-"], BUNDLE);
  writeFileSync(join(r.dir, "decisions", "2026-12-08-a.md"), "# A\n\n- Date: 2026-12-08\n\n## 누가 정했나\n- person · card · money · chose · A\n");
  writeFileSync(join(r.dir, "decisions", "2026-11-01-old.md"), "# Old\n\n- Date: 2026-11-01\n\n## Who chose\n- ai · bundle · data · skipped · old\n");
  writeFileSync(join(r.dir, "decisions", "2026-12-09-plain.md"), "# Plain\n\n- Date: 2026-12-09\n");
  const all = JSON.parse(r.run(["tally", "--json"]).out);
  assert.equal(all.records, 3);
  assert.deepEqual(all.hard, { choices: 7, person: 3, ai: 3, handed: 1, personShare: 42.9 });
  assert.deepEqual(all.hardByWhere.card, { choices: 1, person: 1, ai: 0, handed: 0, personShare: 100 });
  const week = JSON.parse(r.run(["tally", "--since", "2026-12-07", "--until", "2026-12-13", "--json"]).out);
  assert.equal(week.records, 1);
  assert.deepEqual(week.hard, { choices: 1, person: 1, ai: 0, handed: 0, personShare: 100 });
  assert.match(r.run(["tally"]).out, /Hard to undo \(data, schema, money, seen, outside\): 7 choice\(s\)/);
});

test("gate before the merge: fails without a record, passes with one, with none to check, or with nothing hard to undo", () => {
  const r = repo();
  assert.equal(r.run(["gate", "--base", "main"]).code, 0, "nothing changed");
  writeFileSync(join(r.dir, "limits.js"), "const RETRY_LIMIT = 5;\n");
  r.git("add", "-A");
  r.git("commit", "-qm", "limit");
  assert.match(r.run(["gate", "--base", "main"]).out, /^Pass: no changed line of a kind hard to undo \(1 default/);
  work(r);
  const fail = r.run(["gate", "--base", "main"]);
  assert.equal(fail.code, 1);
  assert.match(fail.out, /money\s+store\.js:3/);
  // Untracked, then committed: the record is found either way, a Korean file name included.
  r.run(["bundle-record", "-"], BUNDLE);
  const pass = r.run(["gate", "--base", "main"]);
  assert.equal(pass.code, 0, pass.out);
  assert.match(pass.out, /^Pass: decisions\/.*주문을-파일에.* keeps who chose what/);
  r.git("add", "-A");
  r.git("commit", "-qm", "record");
  assert.equal(r.run(["gate", "--base", "main"]).code, 0);
  // The default branch found without --base, as a session runs it.
  assert.equal(r.run(["gate"]).code, 0);

  const n = repo();
  work(n);
  n.git("commit", "--allow-empty", "-qm", "checked\n\nBeaket-Choices: none");
  const none = n.run(["gate", "--base", "main"]);
  assert.equal(none.code, 0);
  assert.match(none.out, /Beaket-Choices: none/);
});

test("gate leaves out developer-only files, comments, console output and a Map's own methods, not a real write", () => {
  const r = repo();
  mkdirSync(join(r.dir, "docs", "design"), { recursive: true });
  mkdirSync(join(r.dir, "scripts"), { recursive: true });
  mkdirSync(join(r.dir, "src"), { recursive: true });
  writeFileSync(join(r.dir, "docs", "design", "hanger-preview.mjs"), 'writeFileSync(join(HERE, "hanger-4x.png"), png);\nconsole.log(`ok ${msg}`);\n');
  writeFileSync(join(r.dir, "scripts", "report.ts"), 'console.error("usage: report <from> <to>");\n');
  writeFileSync(join(r.dir, "art.build.mjs"), "x\n");
  writeFileSync(join(r.dir, "src", "fx.ts"), ['console.warn(`fx.json: ${e.message}`);', "pending.delete(id);", "ctx.save();", "// writeFileSync(old) was here", "export const fx = 1;", ""].join("\n"));
  writeFileSync(join(r.dir, "index.html"), "<style>\n/* 게이지 0 컷은 포인터를 받는다 */\n#faint { pointer-events: auto; }\n</style>\n");
  r.git("add", "-A");
  r.git("commit", "-qm", "previews and tools");
  const pass = r.run(["gate", "--base", "main"]);
  assert.equal(pass.code, 0, pass.out);
  // The bundle still reads them wide: the session there drops what is not a choice.
  assert.ok(JSON.parse(r.run(["choices", "--base", "main"]).out).count > 0);
  writeFileSync(join(r.dir, "src", "orders.ts"), ["await db.orders.delete(id);", "logger.info(`order ${id}`);", ""].join("\n"));
  r.git("add", "-A");
  r.git("commit", "-qm", "orders");
  const fail = r.run(["gate", "--base", "main"]);
  assert.equal(fail.code, 1, fail.out);
  assert.match(fail.out, /data\s+src\/orders\.ts:1/);
});

test("gate holds back for structure, money and what is sent out, not for what a screen shows", () => {
  const r = repo();
  mkdirSync(join(r.dir, "src", "emails"), { recursive: true });
  mkdirSync(join(r.dir, "locales", "en"), { recursive: true });
  writeFileSync(join(r.dir, "src", "Shell.tsx"), ['<div className="sticky top-0 z-10 md:fixed">', '<p>Pick a plan to upgrade</p>', ""].join("\n"));
  writeFileSync(join(r.dir, "src", "Plan.tsx"), ['<p>No charge was made.</p>', ""].join("\n"));
  writeFileSync(join(r.dir, "locales", "en", "messages.po"), 'msgid "No emails to delete from {name}"\n');
  writeFileSync(join(r.dir, "src", "links.ts"), ['export const GUIDE = "https://claraconverts.com/guide/cal-com";', 'import { price } from "./price";', 'logger.info("invoice.upcoming handled");', 'localStorage.setItem("theme", t);', ""].join("\n"));
  writeFileSync(join(r.dir, "release.sh"), 'local app="$1" helper\n');
  writeFileSync(join(r.dir, "src", "emails", "types.ts"), ["subject: string;", "sender: true,", ""].join("\n"));
  r.git("add", "-A");
  r.git("commit", "-qm", "screens");
  const pass = r.run(["gate", "--base", "main"]);
  assert.equal(pass.code, 0, pass.out);
  writeFileSync(join(r.dir, "next.config.ts"), ["const on = process.env.NEXT_PUBLIC_SENTRY_DSN && rate > 0;", ""].join("\n"));
  writeFileSync(join(r.dir, "src", "emails", "reminder.ts"), ["  sender: evt.hideOrganizerEmail ? SENDER_NAME : sender,", ""].join("\n"));
  r.git("add", "-A");
  r.git("commit", "-qm", "sentry and sender");
  const fail = r.run(["gate", "--base", "main"]);
  assert.equal(fail.code, 1, fail.out);
  assert.match(fail.out, /outside\s+next\.config\.ts:1/);
  assert.match(fail.out, /seen\s+src\/emails\/reminder\.ts:1/);
});

test("gate counts a new package, not a version change of one already listed", () => {
  const r = repo();
  writeFileSync(join(r.dir, "package.json"), '{\n  "devDependencies": {\n    "typescript-eslint": "^8.73.0",\n    "vitest": "^5.1.0"\n  }\n}\n');
  r.git("add", "-A");
  r.git("commit", "-qm", "deps");
  r.git("checkout", "-qb", "bump");
  writeFileSync(join(r.dir, "package.json"), '{\n  "devDependencies": {\n    "typescript-eslint": "^8.74.0",\n    "vitest": "^5.2.0"\n  }\n}\n');
  r.git("commit", "-qam", "bump");
  const bump = r.run(["gate", "--base", "work"]);
  assert.equal(bump.code, 0, bump.out);
  writeFileSync(join(r.dir, "package.json"), '{\n  "devDependencies": {\n    "typescript-eslint": "^8.74.0",\n    "stripe": "^18.0.0",\n    "vitest": "^5.2.0"\n  }\n}\n');
  r.git("commit", "-qam", "add stripe");
  const added = r.run(["gate", "--base", "work"]);
  assert.equal(added.code, 1, added.out);
  assert.match(added.out, /outside\s+package\.json:4/);
  assert.doesNotMatch(added.out, /typescript-eslint/);
});

test("gate writes its verdict to the GitHub step summary", () => {
  const r = repo();
  work(r);
  const summary = join(r.dir, ".summary.md");
  const out = spawnSync(process.execPath, [script, "gate", "--base", "main"], { cwd: r.dir, encoding: "utf8", env: { ...process.env, BEAKET_CONFIG_DIR: join(r.dir, ".cfg"), GITHUB_STEP_SUMMARY: summary } });
  assert.equal(out.status, 1);
  assert.match(readFileSync(summary, "utf8"), /### Beaket: who chose/);
});

test("next, close and reopen work on decisions/ without a team", () => {
  const r = repo();
  r.run(["bundle-record", "-"], BUNDLE);
  const next = r.run(["next"]);
  assert.equal(next.code, 0, next.err);
  const item = JSON.parse(next.out.slice(next.out.indexOf("{")));
  assert.equal(item.item, "가격을 1200원으로 해요");
  assert.match(item.file, /^decisions\/.*\.md$/);
  assert.equal(r.run(["close", "1", "가격은", "이미", "정해졌어요"]).code, 0);
  assert.match(r.run(["next"]).out, /Nothing is left to decide/);
  const [file] = r.records();
  assert.match(r.read(file), /^## 답한 것\n- \d{4}-\d{2}-\d{2}-주문을-파일에-저장하기로: 가격을 1200원으로 해요$/m);
  const re = r.run(["reopen", file, "가격을", "1200원으로", "해요"]);
  assert.equal(re.code, 0, re.err);
  assert.equal(JSON.parse(r.run(["next"]).out.replace(/^[^{]*/, "")).item, "가격을 1200원으로 해요");
  assert.doesNotMatch(r.read(file), /^## 답한 것/m);
  // An answer in another record closes it too, as the page does.
  writeFileSync(join(r.dir, "decisions", "2026-12-10-price.md"), `# 가격은 1200원으로 하기로 했어요\n\n- Date: 2026-12-10\n\n## 답한 것\n- ${file.slice(0, -3)}: 가격을 1200원으로 해요\n`);
  assert.match(r.run(["next"]).out, /Nothing is left to decide/);
});

test("without a decisions/ folder or a team, next says why and the hooks stay silent", () => {
  const r = repo({ decisions: false });
  assert.equal(r.run(["next"]).code, 2);
  assert.equal(r.run(["bundle-rule"]).out, "");
  assert.equal(r.run(["session-start"]).out, "");
  assert.equal(existsSync(join(r.dir, ".cfg")), false);
});

test("the session's rules name the new commands", () => {
  const r = repo();
  const rule = r.run(["bundle-rule"]).out;
  assert.match(rule, /bundle-record -/);
  assert.match(rule, /gate/);
  assert.match(rule, /Beaket-Choices: none/);
  const start = r.run(["session-start"]).out;
  assert.match(start, /"kind: "/);
  assert.match(start, /trail <the record's file> card <the card's kind>/);
});

test("every copy of the script is the same", () => {
  const out = spawnSync(process.execPath, [script, "verify"], { encoding: "utf8" });
  assert.equal(out.status, 0, out.stdout);
});
