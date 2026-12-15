// Checks Orcanva's own agent skills (plan 10): .agents/skills/orcanva-*,
// each linked from .claude/skills/ so Claude Code finds it too.
//
//   pnpm skills:check   exits 1 on any problem
//
// For every skill: SKILL.md frontmatter (name matches the folder, a
// description), its length, relative links in every Markdown file, a
// citation on every rule (and, with full history, that each cited commit
// is in main's history), and no leak in any file: local paths, emails,
// session ids, IPs, hostnames, phone numbers, keys and tokens, or a
// private name. Each
// .claude/skills/orcanva-* must be a symlink to its skill, stored as a
// symlink in git, and the skills stay out of skills-lock.json (it is for
// vendored skills). Every file in plans/ and docs/ gets the leak scan too.
//
// Plain Node runs this, so it imports by relative path with .ts.
import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  statSync,
} from "node:fs";
import path from "node:path";

import {
  checkLinks,
  checkRules,
  checkSkillFile,
  findLeaks,
  posixLinkTarget,
  SKILL_NAME,
} from "../lib/skills/check.ts";
import type { Problem } from "../lib/skills/check.ts";

// SKILLS_ROOT points the check at another checkout (the script's tests)
const ROOT = process.env.SKILLS_ROOT ?? path.join(import.meta.dirname, "..");
const SKILLS = ".agents/skills";
const LINKS = ".claude/skills";
const SYMLINK_MODE = "120000";
// Agents write the plans and decision records too, so they get the same
// leak scan as the skills
const LEAK_SCAN = ["plans", "docs"];

const log = (message: string) => {
  process.stdout.write(`${message}\n`);
};

const repoPath = (absolute: string): string =>
  path.relative(ROOT, absolute).split(path.sep).join("/");

const filesUnder = (folder: string): string[] =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .toSorted();

const git = (...args: string[]): string =>
  execFileSync("git", args, { cwd: ROOT, encoding: "utf-8" }).trim();

const existsInRepo = (target: string): boolean =>
  existsSync(path.join(ROOT, target));

const skillNames = (): string[] =>
  readdirSync(path.join(ROOT, SKILLS), { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.startsWith("orcanva-"))
    .map((entry) => entry.name)
    .toSorted();

// .claude/skills/<name> must be a symlink to ../../.agents/skills/<name>,
// one git stores as a symlink, that reads the same files
const checkLink = (name: string, problems: Problem[]) => {
  const link = path.join(ROOT, LINKS, name);
  const file = `${LINKS}/${name}`;
  const problem = (message: string) => {
    problems.push({ file, line: 1, message });
  };
  if (!existsSync(link) && !lstatSync(link, { throwIfNoEntry: false })) {
    problem(`Missing: link it with ln -s ../../${SKILLS}/${name} ${file}`);
    return;
  }
  if (!lstatSync(link).isSymbolicLink()) {
    problem("Must be a symlink, not a copy (is core.symlinks off?)");
    return;
  }
  const target = posixLinkTarget(readlinkSync(link));
  if (target !== `../../${SKILLS}/${name}`) {
    problem(`Points at ${target}, not ../../${SKILLS}/${name}`);
    return;
  }
  if (realpathSync(link) !== realpathSync(path.join(ROOT, SKILLS, name))) {
    problem("Doesn't resolve to its skill");
    return;
  }
  const mode = git("ls-files", "--stage", "--", file).split(" ")[0] ?? "";
  if (mode !== SYMLINK_MODE) {
    problem(
      mode === ""
        ? "Not committed yet"
        : `Stored in git as mode ${mode}, not as a symlink (${SYMLINK_MODE})`
    );
  }
  const through = readFileSync(path.join(link, "SKILL.md"), "utf-8");
  const direct = readFileSync(
    path.join(ROOT, SKILLS, name, "SKILL.md"),
    "utf-8"
  );
  if (through !== direct) {
    problem("Reads differently from the skill it links to");
  }
};

const orphanLinks = (names: string[], problems: Problem[]) => {
  for (const entry of readdirSync(path.join(ROOT, LINKS))) {
    if (entry.startsWith("orcanva-") && !names.includes(entry)) {
      problems.push({
        file: `${LINKS}/${entry}`,
        line: 1,
        message: `No skill ${SKILLS}/${entry} for this link`,
      });
    }
  }
};

const notLocked = (names: string[], problems: Problem[]) => {
  const lock = JSON.parse(
    readFileSync(path.join(ROOT, "skills-lock.json"), "utf-8")
  ) as { skills: Record<string, unknown> };
  for (const name of Object.keys(lock.skills)) {
    if (names.includes(name) || SKILL_NAME.test(name)) {
      problems.push({
        file: "skills-lock.json",
        line: 1,
        message: `${name} is Orcanva's own skill; skills-lock.json is for vendored ones`,
      });
    }
  }
};

const gitSucceeds = (...args: string[]): boolean =>
  spawnSync("git", args, { cwd: ROOT, stdio: "ignore" }).status === 0;

// Cited commits must be in main's history, when the checkout has the
// history to tell. Existing in .git isn't enough: a squash merge leaves a
// PR branch's own commits out of main, and a shared object store (a
// worktree, or a local clone) still holds them, so they'd pass here and
// fail in CI. Without origin/main (a fresh repo), HEAD's history counts.
const checkShas = (cited: Map<string, string>, problems: Problem[]): string => {
  if (git("rev-parse", "--is-shallow-repository") === "true") {
    return `${cited.size} cited commits not checked (shallow clone)`;
  }
  const base = gitSucceeds("rev-parse", "--verify", "--quiet", "origin/main")
    ? "origin/main"
    : "HEAD";
  let missing = 0;
  for (const [sha, file] of cited) {
    if (!gitSucceeds("merge-base", "--is-ancestor", sha, base)) {
      missing += 1;
      problems.push({
        file,
        line: 1,
        message: `Cites commit ${sha}, which isn't in ${base}'s history`,
      });
    }
  }
  return missing === 0
    ? `${cited.size} cited commits are in ${base}`
    : `${cited.size - missing}/${cited.size} cited commits are in ${base}`;
};

// Returns how many files it scanned
const scanForLeaks = (problems: Problem[]): number => {
  let scanned = 0;
  for (const folder of LEAK_SCAN) {
    const absolute = path.join(ROOT, folder);
    if (!existsSync(absolute)) {
      continue;
    }
    for (const file of filesUnder(absolute)) {
      scanned += 1;
      problems.push(...findLeaks(repoPath(file), readFileSync(file, "utf-8")));
    }
  }
  return scanned;
};

const main = () => {
  const problems: Problem[] = [];
  const names = skillNames();
  if (names.length === 0) {
    problems.push({
      file: SKILLS,
      line: 1,
      message: "No orcanva-* skills found",
    });
  }
  let rules = 0;
  let links = 0;
  let files = 0;
  const cited = new Map<string, string>();
  for (const name of names) {
    const folder = path.join(ROOT, SKILLS, name);
    const skillFile = path.join(folder, "SKILL.md");
    if (!existsSync(skillFile) || !statSync(skillFile).isFile()) {
      problems.push({
        file: repoPath(folder),
        line: 1,
        message: "No SKILL.md",
      });
      continue;
    }
    problems.push(
      ...checkSkillFile(
        repoPath(skillFile),
        readFileSync(skillFile, "utf-8"),
        name
      )
    );
    for (const absolute of filesUnder(folder)) {
      files += 1;
      const file = repoPath(absolute);
      const text = readFileSync(absolute, "utf-8");
      problems.push(...findLeaks(file, text));
      if (file.endsWith(".md")) {
        const linked = checkLinks(file, text, existsInRepo);
        links += linked.checked;
        problems.push(...linked.problems);
        const found = checkRules(file, text);
        rules += found.count;
        problems.push(...found.problems);
        for (const sha of found.shas) {
          cited.set(sha, file);
        }
      }
    }
    checkLink(name, problems);
  }
  orphanLinks(names, problems);
  notLocked(names, problems);
  const shaNote = checkShas(cited, problems);
  const scanned = scanForLeaks(problems);
  const failedLinks = problems.filter((problem) =>
    problem.message.startsWith("Link ")
  ).length;
  log(
    `${names.length} skills, ${files} files, ${rules} rules, ${links - failedLinks}/${links} relative links resolve, ${shaNote}, ${scanned} files in ${LEAK_SCAN.join("/ and ")}/ scanned for leaks`
  );
  for (const problem of problems) {
    log(
      `::error file=${problem.file},line=${problem.line}::${problem.message}`
    );
  }
  if (problems.length > 0) {
    log(`${problems.length} problems`);
    process.exitCode = 1;
  }
};

main();
