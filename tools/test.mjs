#!/usr/bin/env node
// Tests of bin/beaket.mjs without a team (0.25): each runs the script in a new git repository with a decisions/ folder,
// with its config and cache folders in a temporary folder, so that no team of this machine is read and nothing is sent.
//
//   node --test tools/test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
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

// A change that adds a table to the database: a Prisma model and its migration.
function work(r) {
  mkdirSync(join(r.dir, "prisma", "migrations", "20261205000000_orders"), { recursive: true });
  writeFileSync(join(r.dir, "prisma", "schema.prisma"), ['datasource db {\n  provider = "postgresql"\n}', "", "model Order {", "  id    Int @id", "  price Int", "}", ""].join("\n"));
  writeFileSync(join(r.dir, "prisma", "migrations", "20261205000000_orders", "migration.sql"), 'CREATE TABLE "Order" ("id" INTEGER PRIMARY KEY, "price" INTEGER);\n');
  writeFileSync(join(r.dir, "store.js"), ["const price = 1200;", "const TIMEOUT_MS = 3000;", ""].join("\n"));
  r.git("add", "-A");
  r.git("commit", "-qm", "store orders");
}

// The Korean words a record's Who chose lines are written in.
const K = { data: "남기거나 보내는 데이터", money: "돈", seen: "고객에게 보이는 것", outside: "외부 서비스", default: "기본값" };
const line = (who, from, kind, how, words) => `- ${who} · ${from === "card" ? "만들기 전에 물음" : "작업 끝에 물음"} · ${K[kind]} · ${how} · ${words}`;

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
  // In the record's own language, so that it reads without Beaket.
  assert.deepEqual(trail, [
    line("사람", "bundle", "data", "바꿈", "주문을 서버 파일에 저장해요"),
    line("사람", "bundle", "data", "바꿈", "주문 기록을 남겨요"),
    line("팀에 넘김", "bundle", "money", "넘김", "가격을 1200원으로 해요"),
    line("AI 혼자", "bundle", "seen", "답 안 함", "고객에게 확인 메일을 보내요"),
    line("AI 혼자", "bundle", "outside", "답 안 함", "외부 결제 서비스를 불러요"),
    line("사람", "bundle", "default", "그대로 둠", "기다리는 시간을 3초로 해요"),
  ]);
  assert.doesNotMatch(text, /Beaket/, "nothing in the record needs Beaket to be read");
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
    line("사람", "bundle", "seen", "그대로 둠", "선택 4"),
    line("AI 혼자", "bundle", "outside", "답 안 함", "선택 5"),
    line("AI 혼자", "bundle", "default", "묻지 않음", "기다리는 시간을 3초로 해요"),
    line("AI 혼자", "bundle", "default", "묻지 않음", "다시 시도는 5번까지 해요"),
  ]);
  assert.match(r.run(["bundle-rule"]).out, /--round/);

  // "answer: none" on a choice never asked, as a real session wrote it, is the same as no answer line.
  const withNone = answered.replace("kind: default\n", "kind: default\nanswer: none\n");
  const other = repo();
  assert.equal(other.run(["bundle-record", "-"], withNone).code, 0);
  assert.ok(other.read(other.records()[0]).split("\n").includes(line("AI 혼자", "bundle", "default", "묻지 않음", "기다리는 시간을 3초로 해요")));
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
  assert.equal(r.read("2026-12-07-주문은-파일에.md").split("\n").filter((l) => l === line("사람", "card", "data", "골랐음", "주문은 서버의 파일에 저장하기로 했어요")).length, 1, "trail is not written twice");
  const h = r.run(["hand", "-"], CARD);
  assert.equal(h.code, 0, h.err);
  const handed = r.records().find((f) => f.includes("어디에-저장할까요"));
  assert.ok(r.read(handed).split("\n").includes(line("팀에 넘김", "card", "data", "넘김", "주문을 어디에 저장할까요?")));
});

test("tally counts hard-to-undo choices by who, within dates", () => {
  const r = repo();
  r.run(["bundle-record", "-"], BUNDLE);
  // Lines as 0.25 wrote them, in English words, are counted as before.
  writeFileSync(join(r.dir, "decisions", "2026-12-08-a.md"), "# A\n\n- Date: 2026-12-08\n\n## 누가 정했나\n- person · card · money · chose · A\n");
  writeFileSync(join(r.dir, "decisions", "2026-11-01-old.md"), "# Old\n\n- Date: 2026-11-01\n\n## Who chose\n- ai · bundle · data · skipped · old\n");
  writeFileSync(join(r.dir, "decisions", "2026-12-09-plain.md"), "# Plain\n\n- Date: 2026-12-09\n");
  const all = JSON.parse(r.run(["tally", "--json"]).out);
  assert.equal(all.records, 3);
  assert.deepEqual(all.hard, { choices: 7, person: 3, ai: 3, handed: 1, personShare: 42.9 });
  assert.deepEqual(all.hardByWhere.card, { choices: 1, person: 1, ai: 0, handed: 0, personShare: 100 });
  // One day that holds only the record written above, not the bundle's record, which is dated the day the test runs.
  const week = JSON.parse(r.run(["tally", "--since", "2026-12-08", "--until", "2026-12-08", "--json"]).out);
  assert.equal(week.records, 1);
  assert.deepEqual(week.hard, { choices: 1, person: 1, ai: 0, handed: 0, personShare: 100 });
  assert.match(r.run(["tally"]).out, /Hard to undo \(data, schema, money, seen, outside\): 7 choice\(s\)/);
});

test("gate before the merge: fails without a record, passes with one, with none to check, or with nothing hard to undo", () => {
  const r = repo();
  assert.equal(r.run(["gate", "--base", "main"]).code, 0, "nothing changed");
  writeFileSync(join(r.dir, "limits.js"), "const RETRY_LIMIT = 5;\nconst price = 1200;\n");
  r.git("add", "-A");
  r.git("commit", "-qm", "limit");
  assert.match(r.run(["gate", "--base", "main"]).out, /^Pass: no change to a database's structure and no new call to an outside service\./);
  work(r);
  const fail = r.run(["gate", "--base", "main"]);
  assert.equal(fail.code, 1);
  assert.match(fail.out, /schema\s+prisma\/migrations\/20261205000000_orders\/migration\.sql\s+prisma migration: added/);
  assert.match(fail.out, /schema\s+prisma\/schema\.prisma:5\s+Prisma model Order added/);
  assert.match(fail.out, /under decisions\//);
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

// A repository with a database, from main: Prisma (with its migrations) and Drizzle, whose config names its schema.
function withDatabase(r) {
  mkdirSync(join(r.dir, "prisma", "migrations", "20261101000000_init"), { recursive: true });
  mkdirSync(join(r.dir, "src", "db"), { recursive: true });
  mkdirSync(join(r.dir, "src", "forms"), { recursive: true });
  writeFileSync(join(r.dir, "prisma", "schema.prisma"), ["model Order {", "  id    Int @id", "  price Int", "  // what the customer paid", "  paid  Boolean @default(false)", "}", ""].join("\n"));
  writeFileSync(join(r.dir, "prisma", "migrations", "20261101000000_init", "migration.sql"), 'CREATE TABLE "Order" ("id" INTEGER PRIMARY KEY);\n');
  writeFileSync(join(r.dir, "drizzle.config.ts"), 'export default { schema: "./src/db/schema.ts", out: "./drizzle" };\n');
  writeFileSync(join(r.dir, "src", "db", "schema.ts"), 'export const users = pgTable("users", { id: serial("id") });\n');
  writeFileSync(join(r.dir, "src", "forms", "schema.ts"), "export const order = z.object({ price: z.number() });\n");
  r.git("add", "-A");
  r.git("commit", "-qm", "database");
  r.git("checkout", "-qb", "change");
}

test("gate reads a database's structure where the project's own tools say it is, not words in lines or paths", () => {
  const r = repo();
  withDatabase(r);
  // Words that read like a database, money, data or sending, with no change to the structure: all pass.
  writeFileSync(join(r.dir, "prisma", "schema.prisma"), ["model Order {", "  // what the customer paid, true once Stripe says so", "  paid   Boolean   @default(false)", "  id     Int  @id", "  price  Int", "}", ""].join("\n"));
  writeFileSync(join(r.dir, "src", "forms", "schema.ts"), "export const order = z.object({ price: z.number(), currency: z.string() });\n");
  writeFileSync(join(r.dir, "src", "Table.tsx"), ['<button>Add column</button>', '<p>billing: {invoice.amount} USD</p>', ""].join("\n"));
  writeFileSync(join(r.dir, "src", "orders.ts"), ['const price = 1200;', 'fs.writeFileSync(join(process.env.DATA_DIR ?? "./data", "orders.json"), body);', "await db.orders.delete(id);", 'await fetch("/api/orders", { method: "POST" });', 'const GUIDE = "https://example.org/guide";', 'const KEY = process.env.STRIPE_SECRET;', ""].join("\n"));
  mkdirSync(join(r.dir, "scripts", "migrations"), { recursive: true });
  writeFileSync(join(r.dir, "scripts", "migrations", "backfill.ts"), "await prisma.order.updateMany({ data: { paid: true } });\n");
  r.git("add", "-A");
  r.git("commit", "-qm", "words only");
  const pass = r.run(["gate", "--base", "work"]);
  assert.equal(pass.code, 0, pass.out);

  // A column added: the model, by its own line.
  writeFileSync(join(r.dir, "prisma", "schema.prisma"), ["model Order {", "  id    Int @id", "  price Int", "  paid  Boolean @default(false)", "  refundedAt DateTime?", "}", ""].join("\n"));
  r.git("commit", "-qam", "refunds");
  const field = r.run(["gate", "--base", "work"]);
  assert.equal(field.code, 1, field.out);
  assert.match(field.out, /schema\s+prisma\/schema\.prisma:1\s+Prisma model Order changed/);
  assert.doesNotMatch(field.out, /forms|orders\.ts|Table\.tsx/);
  r.git("reset", "-q", "--hard", "HEAD~1");

  // The schema file the Drizzle config names, but not another file called schema.ts.
  writeFileSync(join(r.dir, "src", "db", "schema.ts"), 'export const users = pgTable("users", { id: serial("id"), email: text("email") });\n');
  r.git("commit", "-qam", "email");
  assert.match(r.run(["gate", "--base", "work"]).out, /schema\s+src\/db\/schema\.ts\s+drizzle schema changed/);
  r.git("reset", "-q", "--hard", "HEAD~1");

  // A migration renamed, with not a line of it changed: the order migrations run in changes.
  r.git("mv", "prisma/migrations/20261101000000_init", "prisma/migrations/20261205000000_init");
  r.git("commit", "-qm", "rename");
  const renamed = r.run(["gate", "--base", "work"]);
  assert.equal(renamed.code, 1, renamed.out);
  assert.match(renamed.out, /renamed 20261101000000_init\/migration\.sql to 20261205000000_init\/migration\.sql, which changes the order migrations run in/);
});

// Files at paths, written and committed on a new branch of a repository; returns the branch it started from.
function commitFiles(r, files, message) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(r.dir, path)), { recursive: true });
    writeFileSync(join(r.dir, path), text);
  }
  r.git("add", "-A");
  r.git("commit", "-qm", message);
}

test("gate finds migrations where big projects keep them: Django without manage.py, Alembic set in code or from the root, Knex beside its seeds, Rails plugins, a second Ecto repo", () => {
  // Each layout: what the repository has on its base, a migration the change adds (held back), and a file that only looks
  // like one (passes).
  const layouts = [
    {
      tool: "django",
      base: {
        "pyproject.toml": '[project]\ndependencies = [\n  "django>=5.2",\n  "django-csp>=3.8",\n]\n',
        "src/shop/migrations/__init__.py": "",
        "src/shop/migrations/0001_initial.py": "class Migration: pass\n",
        "fixtures/safe_app/migrations/__init__.py": "",
        "fixtures/safe_app/migrations/0001_initial.py": "class Migration: pass\n",
      },
      held: "src/shop/migrations/0002_order_paid.py",
      passes: "fixtures/safe_app/migrations/0002_bad_flow.py",
    },
    {
      tool: "alembic",
      base: { "app/migrations/alembic.ini": "[alembic]\nfile_template = %%(rev)s_%%(slug)s\n", "app/migrations/env.py": "", "app/migrations/versions/a1_init.py": "" },
      held: "app/migrations/versions/b2_add_avatar.py",
      passes: "app/reports/schemas.py",
    },
    {
      tool: "alembic",
      base: { "pkg/store/db_migrations/alembic.ini": "[alembic]\nscript_location = pkg/store/db_migrations\n", "pkg/store/db_migrations/env.py": "", "pkg/store/db_migrations/versions/a1_init.py": "" },
      held: "pkg/store/db_migrations/versions/b2_add_index.py",
      passes: "pkg/store/tracking.py",
    },
    {
      tool: "knex",
      base: {
        "backend/src/db/knexfile.ts": 'export default { development: { seeds: { directory: "./seeds" }, migrations: { tableName: "app_migrations" } } };\n',
        "backend/src/db/migrations/20250101_init.ts": "",
        "backend/src/db/seeds/1-user.ts": "",
      },
      held: "backend/src/db/migrations/20250725_cert_chain.ts",
      passes: "backend/src/db/seeds/2-org.ts",
    },
    {
      tool: "rails",
      base: { Gemfile: 'gem "rails"\n', "db/migrate/20250101_init.rb": "", "plugins/chat/db/migrate/20250101_chat.rb": "", "plugins/chat/spec/fixtures/db/migrate/20250101_x.rb": "" },
      held: "plugins/chat/db/migrate/20251127_delete_old_defaults.rb",
      passes: "plugins/chat/spec/fixtures/db/migrate/20251127_y.rb",
    },
    {
      tool: "ecto",
      base: { "mix.exs": "defmodule App.MixProject do end\n", "priv/repo/migrations/20230101_init.exs": "", "priv/ingest_repo/migrations/20230101_events.exs": "" },
      held: "priv/ingest_repo/migrations/20241216_add_scroll_depth.exs",
      passes: "priv/ingest_repo/seeds.exs",
    },
  ];
  for (const { tool, base, held, passes } of layouts) {
    const r = repo();
    commitFiles(r, base, "base");
    r.git("checkout", "-qb", "change");
    commitFiles(r, { [passes]: "x = 1\n" }, "looks like one");
    const pass = r.run(["gate", "--base", "work"]);
    assert.equal(pass.code, 0, `${tool}: ${passes}\n${pass.out}`);
    commitFiles(r, { [held]: "x = 1\n" }, "a migration");
    const fail = r.run(["gate", "--base", "work"]);
    assert.equal(fail.code, 1, `${tool}: ${held}\n${fail.out}`);
    assert.match(fail.out, new RegExp(`schema\\s+${held.replace(/[.]/g, "\\.")}\\s+${tool} migration: added`));
  }

  // A package named django-something is not Django.
  const r = repo();
  commitFiles(r, { "requirements.txt": "django-environ==0.11\n", "lib/migrations/__init__.py": "", "lib/migrations/0001_initial.py": "" }, "base");
  r.git("checkout", "-qb", "change");
  commitFiles(r, { "lib/migrations/0002_more.py": "" }, "not django");
  assert.equal(r.run(["gate", "--base", "work"]).code, 0);
});

test("gate counts an outside service's SDK the code starts to call, not a new package or a version bump", () => {
  const r = repo();
  mkdirSync(join(r.dir, "src", "lib"), { recursive: true });
  writeFileSync(join(r.dir, "package.json"), '{\n  "name": "shop",\n  "dependencies": {\n    "@sentry/node": "^8.0.0",\n    "nodemailer": "^6.9.0",\n    "zod": "^3.22.0"\n  }\n}\n');
  writeFileSync(join(r.dir, "src", "lib", "mailer.ts"), ['import { createTransport } from "nodemailer";', "", "const make = () => createTransport({ host: process.env.SMTP_HOST });", "export const mailer = make();", ""].join("\n"));
  writeFileSync(join(r.dir, "src", "welcome.ts"), ['import { mailer } from "./lib/mailer";', "export const welcome = (to) => mailer.sendMail({ to, subject: \"Welcome\" });", ""].join("\n"));
  r.git("add", "-A");
  r.git("commit", "-qm", "mail");
  r.git("checkout", "-qb", "change");

  // A version bump and a new package that is no outside service's SDK: pass.
  writeFileSync(join(r.dir, "package.json"), '{\n  "name": "shop",\n  "dependencies": {\n    "@sentry/node": "^8.0.0",\n    "date-fns": "^4.1.0",\n    "nodemailer": "^6.10.0",\n    "zod": "^3.23.0"\n  }\n}\n');
  // An error report goes to the team's own account at Sentry: no choice to hold the merge for.
  writeFileSync(join(r.dir, "src", "errors.ts"), ['import * as Sentry from "@sentry/node";', "export const report = (e) => Sentry.captureException(e);", ""].join("\n"));
  // Code moved from one changed file to another sends nothing new; a test's own calls run nowhere.
  r.git("mv", "src/welcome.ts", "src/welcome-mail.ts");
  writeFileSync(join(r.dir, "src", "welcome.test.ts"), ['import { mailer } from "./lib/mailer";', "mailer.verify();", ""].join("\n"));
  r.git("add", "-A");
  r.git("commit", "-qm", "bump and move");
  const pass = r.run(["gate", "--base", "work"]);
  assert.equal(pass.code, 0, pass.out);

  // A new mail, sent through the repository's own wrapper of nodemailer.
  writeFileSync(join(r.dir, "src", "refund.ts"), ['import { mailer } from "./lib/mailer";', "export const refunded = (to) => mailer.sendMail({ to, subject: \"Refunded\" });", "export const check = () => mailer.verify();", ""].join("\n"));
  r.git("add", "-A");
  r.git("commit", "-qm", "refund mail");
  const mail = r.run(["gate", "--base", "work"]);
  assert.equal(mail.code, 1, mail.out);
  assert.match(mail.out, /outside\s+src\/refund\.ts:3\s+calls nodemailer: mailer\.verify/);

  // A new outside service: its SDK listed, and the code calling it.
  r.git("reset", "-q", "--hard", "HEAD~1");
  writeFileSync(join(r.dir, "package.json"), '{\n  "name": "shop",\n  "dependencies": {\n    "@sentry/node": "^8.0.0",\n    "date-fns": "^4.1.0",\n    "nodemailer": "^6.10.0",\n    "stripe": "^18.0.0",\n    "zod": "^3.23.0"\n  }\n}\n');
  writeFileSync(join(r.dir, "src", "pay.ts"), ['import Stripe from "stripe";', "const stripe = new Stripe(process.env.STRIPE_KEY);", "export const refund = (id) => stripe.refunds.create({ payment_intent: id });", ""].join("\n"));
  r.git("add", "-A");
  r.git("commit", "-qm", "stripe");
  const added = r.run(["gate", "--base", "work"]);
  assert.equal(added.code, 1, added.out);
  assert.match(added.out, /outside\s+package\.json:7\s+new dependency on stripe/);
  assert.match(added.out, /outside\s+src\/pay\.ts:2\s+calls stripe: new Stripe/);
  assert.doesNotMatch(added.out, /date-fns|zod/);
});

test("gate writes its verdict to the GitHub step summary", () => {
  const r = repo();
  work(r);
  const summary = join(r.dir, ".summary.md");
  const out = spawnSync(process.execPath, [script, "gate", "--base", "main"], { cwd: r.dir, encoding: "utf8", env: { ...process.env, BEAKET_CONFIG_DIR: join(r.dir, ".cfg"), GITHUB_STEP_SUMMARY: summary } });
  assert.equal(out.status, 1);
  assert.match(readFileSync(summary, "utf8"), /### Beaket: who chose/);
});

// A repository that keeps its own decision records in docs/adr (0.27), as a team does before Beaket.
function adrRepo({ numberedTitles = false } = {}) {
  const r = repo({ decisions: false });
  mkdirSync(join(r.dir, "docs", "adr"), { recursive: true });
  writeFileSync(join(r.dir, "docs", "adr", "0001-use-postgres.md"), `# ${numberedTitles ? "1. " : ""}Use Postgres\n\nDate: 2026-10-01\n\n## Status\n\nAccepted\n\n## Context\n\nWe need a database.\n\n## Decision\n\nPostgres.\n\n## Consequences\n\nOne more service.\n`);
  writeFileSync(join(r.dir, "docs", "adr", "0002-keep-orders.md"), `# ${numberedTitles ? "2. " : ""}Keep orders a year\n\nDate: 2026-11-01\n\n## Status\n\nAccepted\n`);
  writeFileSync(join(r.dir, "docs", "adr", "README.md"), "# Decisions\n");
  r.git("add", "-A");
  r.git("commit", "-qm", "adr");
  return r;
}
const adr = (r) => readdirSync(join(r.dir, "docs", "adr")).filter((f) => /^\d{4}-/.test(f));

test("a folder of the team's own decision records does not turn Beaket on by itself", () => {
  const r = adrRepo();
  assert.equal(r.run(["session-start"]).out, "");
  assert.equal(r.run(["bundle-rule"]).out, "");
  assert.equal(r.run(["plain-words"]).out, "");
  const next = r.run(["next"]);
  assert.equal(next.code, 2);
  assert.match(next.err, /not on in this repository/);
  assert.match(r.run(["bundle-record", "-"], BUNDLE).err, /not on in this repository/);
  assert.deepEqual(adr(r), ["0001-use-postgres.md", "0002-keep-orders.md"]);
  assert.equal(existsSync(join(r.dir, ".cfg")), false, "nothing kept on this machine");
  // The check before the merge still runs, and offers the team's folder first for the record.
  work(r);
  assert.match(r.run(["gate", "--base", "main"]).out, /in the folder the author picks .*docs\/adr\/ \(2 decision record\(s\).*then decisions\/ \(a new folder\)/);
});

test("turned on here, the first record asks where once; after it, the records decide, for everyone", () => {
  const r = adrRepo();
  const on = r.run(["on"]);
  assert.equal(on.code, 0, on.err);
  assert.match(on.out, /nothing was written to the repository/);
  assert.equal(r.git("status", "--porcelain").includes("docs/"), false);
  assert.match(r.run(["session-start"]).out, /ask the person once where to keep .*docs\/adr\/ \(2 decision record\(s\).*then decisions\/ \(a new folder\)/);
  assert.match(r.run(["status"]).out, /ask the person once where/);
  assert.match(r.run(["bundle-rule"]).out, /--folder/);
  // Before the first record: asked, with the team's own folder offered first.
  const ask = r.run(["bundle-record", "-"], BUNDLE);
  assert.notEqual(ask.code, 0);
  assert.match(ask.err, /Ask the person once.*docs\/adr\/ \(2 decision record\(s\).*then decisions\/.*--folder/);
  assert.deepEqual(adr(r), ["0001-use-postgres.md", "0002-keep-orders.md"]);
  assert.match(r.run(["bundle-record", "-", "--folder", "../elsewhere"], BUNDLE).err, /inside the repository/);
  // The answer, once: the record is numbered as the team's are.
  const first = r.run(["bundle-record", "--folder", "docs/adr", "-"], BUNDLE);
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /^Wrote docs\/adr\/0003-주문을-파일에-저장하기로\.md/);
  assert.equal(existsSync(join(r.dir, "decisions")), false, "no decisions/ beside the team's own");
  // The record, not yet committed, already answers the question: the next one is not asked, and another folder is refused.
  assert.match(r.run(["session-start"]).out, /in docs\/adr\/ at the root of the repository/);
  assert.match(r.run(["bundle-record", "--folder", "decisions", "-"], BUNDLE).err, /in docs\/adr\/ already/);
  const second = r.run(["bundle-record", "-"], BUNDLE.replace("주문을 파일에 저장하기로", "주문을 하루 보관하기로"));
  assert.equal(second.code, 0, second.err);
  assert.match(second.out, /^Wrote docs\/adr\/0004-/);
  work(r);
  assert.match(r.run(["gate", "--base", "main"]).out, /^Pass: docs\/adr\/0003-주문을-파일에-저장하기로\.md, docs\/adr\/0004-/);
  assert.match(JSON.parse(r.run(["next"]).out.replace(/^[^{]*/, "")).file, /^docs\/adr\/000[34]-/);
  // A teammate's machine, never turned on: the records (committed with the change) turn Beaket on there and say where new ones go.
  assert.equal(r.git("status", "--porcelain", "docs"), "");
  assert.equal(r.run(["off"]).code, 0);
  assert.match(r.run(["off"]).out, /stays on .*docs\/adr\//);
  assert.match(r.run(["session-start"]).out, /in docs\/adr\/ at the root of the repository/);
  const third = r.run(["bundle-record", "-"], BUNDLE.replace("주문을 파일에 저장하기로", "주문 메일을 보내기로"));
  assert.equal(third.code, 0, third.err);
  assert.match(third.out, /^Wrote docs\/adr\/0005-/);
});

test("a handed question asks where too, before the first record", () => {
  const r = adrRepo();
  r.run(["on"]);
  assert.match(r.run(["hand", "-"], CARD).err, /Ask the person once/);
  const h = r.run(["hand", "--folder", "docs/adr", "-"], CARD);
  assert.equal(h.code, 0, h.err);
  assert.match(h.out, /docs\/adr\/0003-/);
  assert.match(r.run(["status"]).out, /records are kept in .*docs\/adr/);
});

test("an ADR folder that numbers its titles gets the number in the record's title too", () => {
  const r = adrRepo({ numberedTitles: true });
  r.run(["on"]);
  const out = r.run(["bundle-record", "--folder", "docs/adr", "-"], BUNDLE);
  assert.equal(out.code, 0, out.err);
  assert.match(readFileSync(join(r.dir, "docs", "adr", "0003-주문을-파일에-저장하기로.md"), "utf8"), /^# 3\. 주문을 파일에 저장하기로 했어요$/m);
});

test("records in two folders: new ones go to the one with the most, and the session says so", () => {
  const r = repo();
  r.run(["bundle-record", "-"], BUNDLE);
  r.run(["bundle-record", "-"], BUNDLE.replace("주문을 파일에 저장하기로", "주문을 하루 보관하기로"));
  mkdirSync(join(r.dir, "docs", "adr"), { recursive: true });
  const [one] = r.records();
  writeFileSync(join(r.dir, "docs", "adr", "0001-other.md"), r.read(one));
  const start = r.run(["session-start"]).out;
  assert.match(start, /more than one folder: decisions\/ \(2\), docs\/adr\/ \(1\)\. New ones go to decisions\//);
  const out = r.run(["bundle-record", "-"], BUNDLE.replace("주문을 파일에 저장하기로", "주문 메일을 보내기로"));
  assert.match(out.out, /^Wrote decisions\//);
});

test("a decisions/ folder at the root turns Beaket on, whatever it holds", () => {
  const r = repo();
  writeFileSync(join(r.dir, "decisions", "2026-11-01-orders.md"), "# Orders go to Postgres\n\nWe talked and chose Postgres.\n");
  r.git("add", "-A");
  r.git("commit", "-qm", "a record written by hand");
  const start = r.run(["session-start"]).out;
  assert.match(start, /in decisions\/ at the root of the repository/);
  assert.match(start, /Orders go to Postgres/);
  assert.notEqual(r.run(["bundle-rule"]).out, "");
});

test("on is kept for the repository: its remote, so every clone and worktree of it is on, and the session gets the rules at once", () => {
  const r = repo({ decisions: false });
  r.git("remote", "add", "origin", "https://someone@GitHub.com/Acme/Shop.git");
  const on = r.run(["on"]);
  assert.equal(on.code, 0, on.err);
  assert.match(on.out, /for every clone and worktree/);
  assert.match(on.out, /Beaket's rules, to follow in this session from now on/);
  assert.match(on.out, /only folder to offer/);
  assert.deepEqual(Object.keys(JSON.parse(readFileSync(join(r.dir, ".cfg", "on.json"), "utf8")).repos), ["remote:github.com/acme/shop"]);
  // The only place to offer: the first record goes there without a question.
  const first = r.run(["bundle-record", "-"], BUNDLE);
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /^Wrote decisions\//);
  // A worktree and another clone with the same remote, with this machine's settings.
  const wt = join(r.dir, "..", r.dir.split("/").pop() + "-wt");
  r.git("worktree", "add", "-q", wt, "main");
  const env = { ...process.env, BEAKET_CONFIG_DIR: join(r.dir, ".cfg"), BEAKET_CACHE_DIR: join(r.dir, ".cache"), CLAUDECODE: "" };
  const start = (cwd) => spawnSync(process.execPath, [script, "session-start"], { cwd, encoding: "utf8", env }).stdout;
  assert.notEqual(start(wt), "");
  const clone = mkdtempSync(join(tmpdir(), "beaket-clone-"));
  execFileSync("git", ["clone", "-q", r.dir, clone]);
  execFileSync("git", ["remote", "set-url", "origin", "git@github.com:acme/shop.git"], { cwd: clone });
  assert.notEqual(start(clone), "");
  assert.equal(r.run(["off"]).code, 0);
  assert.equal(start(wt), "", "off for every clone and worktree too");
});

test("a team's ADR folder: README and template are not records; every folder is read; two records with one number are named", () => {
  const r = adrRepo();
  writeFileSync(join(r.dir, "docs", "adr", "template.md"), "# NUMBER. TITLE\n\nDate: DATE\n\n## Status\n\nSTATUS\n");
  r.run(["on"]);
  const first = r.run(["bundle-record", "--folder", "docs/adr", "-"], BUNDLE);
  assert.equal(first.code, 0, first.err);
  const start = r.run(["session-start"]).out;
  assert.doesNotMatch(start, /docs\/adr\/README\.md|docs\/adr\/template\.md/);
  assert.match(start, /docs\/adr\/0003-/);
  // Another branch took the same number.
  writeFileSync(join(r.dir, "docs", "adr", "0003-other.md"), readFileSync(join(r.dir, "docs", "adr", adr(r).find((f) => f.startsWith("0003-주문"))), "utf8").replace("주문을 파일에 저장하기로 했어요", "주문 메일을 보내기로 했어요"));
  work(r);
  const gate = r.run(["gate", "--base", "main"]);
  assert.equal(gate.code, 0, gate.out + gate.err);
  assert.match(gate.out, /Records share a number: docs\/adr\/0003-/);
  assert.match(r.run(["session-start"]).out, /share a number/);
  // A Beaket record in a second folder is listed and counted too.
  mkdirSync(join(r.dir, "decisions"));
  writeFileSync(join(r.dir, "decisions", "2026-12-01-mail.md"), readFileSync(join(r.dir, "docs", "adr", "0003-other.md"), "utf8").replace("주문 메일을 보내기로 했어요", "메일은 하루 한 번 보내기로 했어요"));
  assert.match(r.run(["session-start"]).out, /메일은 하루 한 번/);
  assert.match(r.run(["tally"]).out, /3 record/);
});

test("a record takes the form of the team's own: Nygard's status section, date line and headings", () => {
  const r = adrRepo({ numberedTitles: true });
  r.run(["on"]);
  const out = r.run(["bundle-record", "--folder", "docs/adr", "-"], BUNDLE);
  assert.equal(out.code, 0, out.err);
  const rec = readFileSync(join(r.dir, "docs", "adr", "0003-주문을-파일에-저장하기로.md"), "utf8");
  assert.match(rec, /^# 3\. 주문을 파일에 저장하기로 했어요\n\nDate: \d{4}-\d{2}-\d{2}\nDecided by: 박서연\n/);
  assert.match(rec, /^## Status\n\nAccepted$/m);
  assert.match(rec, /^## Context\n/m);
  assert.match(rec, /^## Decision\n/m);
  assert.ok(rec.indexOf("## Context") < rec.indexOf("## Decision"));
  assert.match(rec, /^## 누가 정했나$/m, "Beaket's own sections stay");
  // fit on a record already in their form changes nothing.
  assert.match(r.run(["fit", "docs/adr/0003-주문을-파일에-저장하기로.md"]).out, /nothing to change/);
  assert.equal(readFileSync(join(r.dir, "docs", "adr", "0003-주문을-파일에-저장하기로.md"), "utf8"), rec);
  // A handed question is still proposed.
  const h = r.run(["hand", "-"], CARD);
  assert.equal(h.code, 0, h.err);
  assert.match(readFileSync(join(r.dir, h.out.match(/docs\/adr\/[^\s,]+?\.md/)[0]), "utf8"), /^## Status\n\nProposed$/m);
});

test("a record takes the form of MADR: front matter and its headings; fit does it for a record written by hand", () => {
  const r = repo({ decisions: false });
  mkdirSync(join(r.dir, "docs", "decisions"), { recursive: true });
  writeFileSync(join(r.dir, "docs", "decisions", "0001-use-x.md"), "---\nstatus: accepted\ndate: 2026-10-01\ndecision-makers: Jin\n---\n\n# Use X\n\n## Context and Problem Statement\n\nWe need X.\n\n## Considered Options\n\n* X\n* Y\n\n## Decision Outcome\n\nChosen option: X.\n");
  r.git("add", "-A");
  r.git("commit", "-qm", "madr");
  r.run(["on"]);
  const out = r.run(["bundle-record", "--folder", "docs/decisions", "-"], BUNDLE);
  assert.equal(out.code, 0, out.err);
  const rec = readFileSync(join(r.dir, "docs", "decisions", "0002-주문을-파일에-저장하기로.md"), "utf8");
  assert.match(rec, /^---\nstatus: accepted\ndate: \d{4}-\d{2}-\d{2}\ndecision-makers: 박서연\n---\n\n# 주문을/);
  assert.match(rec, /^## Context and Problem Statement$/m);
  assert.match(rec, /^## Considered Options$/m);
  assert.match(rec, /^## Decision Outcome$/m);
  // A record written by hand in Beaket's own form.
  const hand = join(r.dir, "docs", "decisions", "0003-hand.md");
  writeFileSync(hand, "# 메일은 하루 한 번\n\n- Date: 2026-12-05\n- Decided by: 박서연\n\n## 상황\n메일이 많아요.\n\n## 고를 것\n- 매번\n- 하루 한 번\n\n## 결정\n하루 한 번 보내요.\n\n## 왜\n- 시끄러워요\n\n## 이 결정이 맞으려면\n- 메일이 하루 열 통이 넘어요\n\n## 다시 볼 때\n- 고객이 늦다고 할 때\n");
  const fit = r.run(["fit", "docs/decisions/0003-hand.md"]);
  assert.equal(fit.code, 0, fit.err);
  const fitted = readFileSync(hand, "utf8");
  assert.match(fitted, /^---\nstatus: accepted\ndate: 2026-12-05\n/);
  assert.match(fitted, /^## Decision Outcome$/m);
  assert.match(fitted, /^### 왜$/m);
  assert.match(r.run(["fit", "docs/decisions/0003-hand.md"]).out, /nothing to change/);
  assert.equal(readFileSync(hand, "utf8"), fitted);
  assert.match(fitted, /^## 이 결정이 맞으려면$/m, "still known as Beaket's");
  assert.match(r.run(["session-start"]).out, /메일은 하루 한 번/);
});

test("records whose title is in the front matter: listed by that title, and a new record keeps the title there", () => {
  const r = repo();
  writeFileSync(join(r.dir, "decisions", "2026-11-30-step-aside.md"), "---\nschema: 1\ntitle: 비켜 서기는 가까운 곳에서 찾는다\nstatus: accepted\ndecided_at: 2026-11-30\nowner: \"@jin\"\n---\n## 결정\n가까운 곳.\n\n## 이유\n멀리 걸으면 자리를 뜬다.\n\n## 당시 상황과 제약\n좁은 화면.\n\n## 검토했지만 택하지 않은 안\n- 끝까지 걷기\n");
  r.git("add", "-A");
  r.git("commit", "-qm", "their record");
  assert.match(r.run(["session-start"]).out, /- 비켜 서기는 가까운 곳에서 찾는다 \(2026-11-30\)/);
  const out = r.run(["bundle-record", "-"], BUNDLE);
  assert.equal(out.code, 0, out.err);
  const [file] = r.records().filter((f) => f.includes("주문"));
  const rec = r.read(file);
  assert.match(rec, /^---\ntitle: 주문을 파일에 저장하기로 했어요\nstatus: accepted\ndecided_at: \d{4}-\d{2}-\d{2}\nowner: "@jin"\n---\n/, "the account their records name for this person");
  assert.doesNotMatch(rec, /^# /m, "no heading title where theirs have none");
  assert.match(rec, /^## 당시 상황과 제약$/m);
  assert.match(rec, /^## 결정$/m);
  assert.match(rec, /^## 이유$/m);
  assert.match(r.run(["fit", "decisions/" + file]).out, /nothing to change/);
  assert.equal(JSON.parse(r.run(["next"]).out.replace(/^[^{]*/, "")).title, "주문을 파일에 저장하기로 했어요");
});

test("where the team's records name a GitHub account as the decider, the person is named by theirs, never guessed", () => {
  const theirs = (r, name, owner) => writeFileSync(join(r.dir, "decisions", name), `---\ntitle: ${name}\nstatus: accepted\ndecided_at: 2026-11-30\nowner: "${owner}"\n---\n## 결정\n가까운 곳.\n\n## 이유\n멀리 걸으면 자리를 뜬다.\n`);
  const owner = (r) => {
    const out = r.run(["bundle-record", "-"], BUNDLE);
    assert.equal(out.code, 0, out.err);
    const file = r.records().find((f) => f.includes("주문"));
    const got = /^owner: (.+)$/m.exec(r.read(file))?.[1];
    rmSync(join(r.dir, "decisions", file));
    return got;
  };
  // The records this person's commits added all name one account: that is theirs.
  const r = repo();
  theirs(r, "2026-11-30-a.md", "@jin");
  theirs(r, "2026-11-30-b.md", "@jin");
  r.git("add", "-A");
  r.git("commit", "-qm", "their records");
  assert.equal(owner(r), '"@jin"');
  // A GitHub no-reply address or github.user says it outright.
  r.git("config", "user.email", "77+seoyeon@users.noreply.github.com");
  assert.equal(owner(r), '"@seoyeon"');
  r.git("config", "user.email", "test@example.com");
  r.git("config", "github.user", "sy-park");
  assert.equal(owner(r), '"@sy-park"');
  r.git("config", "--unset", "github.user");
  // Records naming two accounts: no account is picked, the name stays.
  theirs(r, "2026-11-30-c.md", "@dana");
  r.git("add", "-A");
  r.git("commit", "-qm", "another");
  assert.equal(owner(r), "박서연");
  // A team that names people by name: the name, as before.
  const n = repo();
  theirs(n, "2026-11-30-a.md", "Jin Park");
  n.git("add", "-A");
  n.git("commit", "-qm", "their records");
  assert.equal(owner(n), "박서연");
});

test("a Beaket record is known by its shape: not the team's own ADRs, not an ignored file", () => {
  const r = adrRepo();
  mkdirSync(join(r.dir, "notes"), { recursive: true });
  writeFileSync(join(r.dir, ".gitignore"), "notes/\n");
  writeFileSync(join(r.dir, "notes", "draft.md"), "# 주문\n\n## 상황\n주문\n\n## 고를 것\n어디?\n");
  writeFileSync(join(r.dir, "docs", "adr", "0003-한국어.md"), "# 주문 저장\n\n## 상태\n승인\n\n## 상황\n주문\n\n## 결정\n파일\n\n## 결과\n빠름\n");
  assert.equal(r.run(["session-start"]).out, "", "an ignored file or the team's own ADRs, in English or Korean, turn nothing on");
  // A record of the oldest template (Decision, Why, Talked with, Rejected, Still open, Revisit when) is Beaket's.
  const old = adrRepo();
  writeFileSync(join(old.dir, "docs", "adr", "0003-old.md"), "# Keep orders in a file\n\n- Date: 2026-10-21\n\n## Decision\nA file.\n\n## Why\nFew orders.\n\n## Talked with\n- Dana\n\n## Revisit when\n- orders grow\n");
  assert.match(old.run(["session-start"]).out, /in docs\/adr\/ at the root of the repository/);
  // The same shape, committed anywhere in the repository, is Beaket's record, whatever the folder.
  mkdirSync(join(r.dir, "design", "choices"), { recursive: true });
  writeFileSync(join(r.dir, "design", "choices", "orders.md"), "# 주문은 파일에\n\n- Date: 2026-12-01\n\n## 상황\n주문\n\n## 고를 것\n어디?\n");
  assert.match(r.run(["session-start"]).out, /in design\/choices\/ at the root of the repository/);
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

test("without a decisions/ folder, a record or a team, next says why and the hooks stay silent", () => {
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
