// Runs scripts/check-skills.ts the way CI does (plain Node) against small
// throwaway git repos, to check what only the script sees: the symlinks in
// .claude/skills, how git stores them, a fresh clone, and skills-lock.json.
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

const SCRIPT = path.join(import.meta.dirname, "check-skills.ts");
const NAME = "orcanva-demo";
const SKILL = `---
name: ${NAME}
description: Use when testing the skill checker.
---

# Demo

## Rules

- Cite the failure behind each rule ([notes](references/notes.md)).
`;

const made: string[] = [];

afterEach(() => {
  for (const folder of made.splice(0)) {
    rmSync(folder, { force: true, recursive: true });
  }
});

const git = (root: string, ...args: string[]) =>
  execFileSync(
    "git",
    ["-c", "user.name=Test", "-c", "user.email=test@example.com", ...args],
    { cwd: root, encoding: "utf-8" }
  );

const write = (root: string, file: string, text: string) => {
  mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  writeFileSync(path.join(root, file), text);
};

// A repo with one good skill, linked from .claude/skills and committed
const repo = (): string => {
  const root = mkdtempSync(path.join(tmpdir(), "skills-check-"));
  made.push(root);
  write(root, `.agents/skills/${NAME}/SKILL.md`, SKILL);
  write(root, `.agents/skills/${NAME}/references/notes.md`, "# Notes\n");
  write(root, "skills-lock.json", '{ "version": 1, "skills": {} }\n');
  mkdirSync(path.join(root, ".claude/skills"), { recursive: true });
  symlinkSync(
    `../../.agents/skills/${NAME}`,
    path.join(root, ".claude/skills", NAME)
  );
  git(root, "init", "--quiet", "--initial-branch=main");
  git(root, "add", ".");
  git(root, "commit", "--quiet", "-m", "skills");
  return root;
};

// A rule in the skill that cites a commit
const cite = (root: string, sha: string) => {
  write(
    root,
    `.agents/skills/${NAME}/SKILL.md`,
    `${SKILL}- Learned the hard way (\`${sha.slice(0, 7)}\`).\n`
  );
};

const check = (root: string) => {
  const run = spawnSync(process.execPath, [SCRIPT], {
    encoding: "utf-8",
    env: { ...process.env, SKILLS_ROOT: root },
  });
  return { output: run.stdout + run.stderr, status: run.status };
};

describe("check-skills on plain Node", () => {
  it("passes a committed skill with its symlink, and counts what it checked", () => {
    const { output, status } = check(repo());
    expect(output).toContain(
      "1 skills, 2 files, 1 rules, 1/1 relative links resolve"
    );
    expect(status).toBe(0);
  });

  it("still passes on a fresh clone: git keeps the symlink", () => {
    const clone = mkdtempSync(path.join(tmpdir(), "skills-clone-"));
    made.push(clone);
    execFileSync("git", ["clone", "--quiet", repo(), clone]);
    expect(check(clone).status).toBe(0);
  });

  it("fails on a seeded leak in any file of a skill", () => {
    const root = repo();
    write(
      root,
      `.agents/skills/${NAME}/references/notes.md`,
      "Logs are in /home/someone/app.\n"
    );
    const { output, status } = check(root);
    expect(output).toContain(
      `::error file=.agents/skills/${NAME}/references/notes.md,line=1::Contains a local path`
    );
    expect(status).toBe(1);
  });

  it("scans plans/ and docs/ for leaks too", () => {
    const root = repo();
    write(root, "plans/a.md", "# Plan\n\nRan on 192.168.1.20.\n");
    write(root, "docs/decisions/b.md", "# Decision\n\nNothing private.\n");
    const { output, status } = check(root);
    expect(output).toContain("2 files in plans/ and docs/ scanned for leaks");
    expect(output).toContain(
      "::error file=plans/a.md,line=3::Contains a private IP address"
    );
    expect(output).not.toContain("file=docs/");
    expect(status).toBe(1);
  });

  it("fails on a broken link and an uncited rule", () => {
    const root = repo();
    write(
      root,
      `.agents/skills/${NAME}/SKILL.md`,
      `${SKILL}- No citation here.\n\nSee [gone](references/gone.md).\n`
    );
    const { output, status } = check(root);
    expect(output).toContain("Rule cites no failure");
    expect(output).toContain("Link references/gone.md doesn't resolve");
    expect(output).toContain("1/2 relative links resolve");
    expect(status).toBe(1);
  });

  it("passes a cited commit in main's history", () => {
    const root = repo();
    cite(root, git(root, "rev-parse", "HEAD"));
    const { output, status } = check(root);
    expect(output).toContain("1 cited commits are in HEAD");
    expect(status).toBe(0);
  });

  it("fails on a cited commit .git holds but main's history doesn't", () => {
    const root = repo();
    // An object in the store on no branch, like a squashed PR's own commit
    const orphan = git(
      root,
      "commit-tree",
      "HEAD^{tree}",
      "-m",
      "orphan"
    ).trim();
    cite(root, orphan);
    const { output, status } = check(root);
    expect(output).toContain(
      `Cites commit ${orphan.slice(0, 7)}, which isn't in HEAD's history`
    );
    expect(output).toContain("0/1 cited commits are in HEAD");
    expect(status).toBe(1);
  });

  it("checks against origin/main, so a PR can't cite its own commits", () => {
    const clone = mkdtempSync(path.join(tmpdir(), "skills-clone-"));
    made.push(clone);
    execFileSync("git", ["clone", "--quiet", repo(), clone]);
    git(clone, "switch", "--quiet", "-c", "feature");
    write(clone, "notes.txt", "a fix\n");
    git(clone, "add", ".");
    git(clone, "commit", "--quiet", "-m", "fix");
    cite(clone, git(clone, "rev-parse", "HEAD"));
    const { output, status } = check(clone);
    expect(output).toContain("which isn't in origin/main's history");
    expect(status).toBe(1);
  });

  it("fails when .claude/skills holds a copy instead of a symlink", () => {
    const root = repo();
    const link = path.join(root, ".claude/skills", NAME);
    rmSync(link);
    cpSync(path.join(root, ".agents/skills", NAME), link, { recursive: true });
    expect(check(root).output).toContain("Must be a symlink, not a copy");
  });

  it("fails when the link points somewhere else", () => {
    const root = repo();
    const link = path.join(root, ".claude/skills", NAME);
    rmSync(link);
    symlinkSync(`../../.agents/skills/${NAME}/references`, link);
    expect(check(root).output).toContain(
      `Points at ../../.agents/skills/${NAME}/references`
    );
  });

  it("fails when git stores the link as a plain file", () => {
    const root = repo();
    const file = `.claude/skills/${NAME}`;
    const blob = execFileSync("git", ["hash-object", "-w", "--stdin"], {
      cwd: root,
      encoding: "utf-8",
      input: `../../.agents/skills/${NAME}`,
    }).trim();
    git(root, "update-index", "--cacheinfo", `100644,${blob},${file}`);
    expect(check(root).output).toContain(
      "Stored in git as mode 100644, not as a symlink (120000)"
    );
  });

  it("fails on a link nobody committed, and on a link with no skill", () => {
    const root = repo();
    symlinkSync(
      "../../.agents/skills/orcanva-gone",
      path.join(root, ".claude/skills/orcanva-gone")
    );
    const second = "orcanva-second";
    cpSync(
      path.join(root, ".agents/skills", NAME),
      path.join(root, ".agents/skills", second),
      { recursive: true }
    );
    write(
      root,
      `.agents/skills/${second}/SKILL.md`,
      SKILL.replace(`name: ${NAME}`, `name: ${second}`)
    );
    symlinkSync(
      `../../.agents/skills/${second}`,
      path.join(root, ".claude/skills", second)
    );
    const { output } = check(root);
    expect(output).toContain(
      "No skill .agents/skills/orcanva-gone for this link"
    );
    expect(output).toContain(
      `::error file=.claude/skills/${second},line=1::Not committed yet`
    );
  });

  it("fails when skills-lock.json lists an Orcanva skill", () => {
    const root = repo();
    write(
      root,
      "skills-lock.json",
      JSON.stringify({ skills: { [NAME]: {} }, version: 1 })
    );
    expect(check(root).output).toContain(
      `${NAME} is Orcanva's own skill; skills-lock.json is for vendored ones`
    );
  });
});
