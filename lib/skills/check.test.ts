import { describe, expect, it } from "vitest";

import {
  checkLinks,
  checkRules,
  checkSkillFile,
  findLeaks,
  MAX_SKILL_LINES,
  PRIVATE_WORD_HASHES,
  parseFrontmatter,
  relativeLinks,
  wordHash,
} from "@/lib/skills/check";

const FILE = ".agents/skills/orcanva-demo/SKILL.md";

const leaksIn = (text: string, hashes?: ReadonlySet<string>): string[] =>
  findLeaks(FILE, text, hashes).map((problem) => problem.message);

// Token-shaped strings are put together here so no scanner mistakes this
// file for a leak
const fake = (...parts: string[]): string => parts.join("");

describe("findLeaks", () => {
  it.each([
    ["a local path", "see /home/someone/projects/app"],
    ["a local path", "in /Users/someone/Desktop"],
    ["a local path", String.raw`at C:\Users\someone\app`],
    ["a local path", "the config in ~/.config/app"],
    ["an email address", "ask jane.doe@corp.io"],
    [
      "a UUID (session or record id)",
      "session 00000000-1111-4222-8333-444444444444",
    ],
    ["an agent session address", "reply to Q1w:Abcde:Fghij"],
    ["an IP address", "the box at 192.168.1.20"],
    ["a local service port", "the hub on 127.0.0.1:9999"],
    ["a local service port", "open localhost:5173"],
    ["a machine hostname", "ssh build-box.local"],
    ["a machine hostname", "on runner.tail1234.ts.net"],
    ["a phone number", "call +44 20 7946 0958"],
    ["an API key or token", fake("key ", "sk_", "live_", "a".repeat(24))],
    ["an API key or token", fake("key ", "sk-", "ant-", "b".repeat(30))],
    ["an API key or token", fake("gh", "p_", "c".repeat(36))],
    ["an API key or token", fake("AK", "IA", "ABCDEFGHIJKLMNOP")],
    ["an API key or token", fake("or", "c_", "d".repeat(43))],
    ["a private key", fake("-----BEGIN ", "RSA PRIVATE KEY-----")],
    [
      "a JSON web token",
      fake("ey", "J", "a".repeat(12), ".", "b".repeat(12), ".", "c".repeat(12)),
    ],
    ["a URL with a password", "postgres://app:hunter22@db.example.com/app"],
    ["a secret assignment", fake("API_", "KEY=", "abcdef0123456789")],
  ])("blocks %s: %s", (what, text) => {
    expect(leaksIn(text)).toContain(`Contains ${what}`);
  });

  it("blocks a private word from the list, in any case, as a whole word", () => {
    const hashes = new Set([wordHash("grommash")]);
    expect(leaksIn("Run it on Grommash, then", hashes)).toEqual([
      "Contains a private machine, tool or worktree name",
    ]);
    expect(leaksIn("grommashes and ungrommash", hashes)).toEqual([]);
  });

  it("keeps the real list as hashes only", () => {
    expect(PRIVATE_WORD_HASHES.size).toBeGreaterThanOrEqual(10);
    for (const hash of PRIVATE_WORD_HASHES) {
      expect(hash).toMatch(/^[\da-f]{16}$/u);
    }
  });

  it("lets through what a skill legitimately says", () => {
    const text = [
      "Run `pnpm dev`, then open http://localhost:3000 (127.0.0.1 works too).",
      "Fixed in PR #26 (`f266245`); see [the test](../../../lib/export/zip.test.ts).",
      "Write to user@example.com in fixtures, never a real address.",
      "Import from `@tanstack/react-query` and `@/lib/editor/store`.",
      "The API token starts with `orc_`, then 43 characters.",
      "Version 1.2.3 of the lib, node 24, 1,215 tests.",
      "There is no `.env.local` on this machine.",
      "tokens: 3, secret: none",
    ].join("\n");
    expect(leaksIn(text)).toEqual([]);
  });

  it("reports the line of each leak", () => {
    expect(findLeaks(FILE, "fine\nat /home/x/y\nfine")).toEqual([
      { file: FILE, line: 2, message: "Contains a local path" },
    ]);
  });
});

const SKILL = `---
name: orcanva-demo
description: Use when demoing the checker.
---

# Demo
`;

describe("checkSkillFile", () => {
  it("passes a skill whose name matches its folder", () => {
    expect(checkSkillFile(FILE, SKILL, "orcanva-demo")).toEqual([]);
  });

  it("needs frontmatter with a name and a description", () => {
    expect(
      checkSkillFile(FILE, "# No frontmatter", "orcanva-demo")
    ).toHaveLength(1);
    const messages = checkSkillFile(
      FILE,
      "---\nname: demo\ndescription:\n---\n",
      "orcanva-demo"
    ).map((problem) => problem.message);
    expect(messages).toEqual([
      'name "demo" must look like orcanva-<words>',
      'name "demo" must match its folder "orcanva-demo"',
      "description must say when to load the skill",
    ]);
  });

  it("keeps SKILL.md short", () => {
    const long = `${SKILL}${"line\n".repeat(MAX_SKILL_LINES)}`;
    expect(checkSkillFile(FILE, long, "orcanva-demo")[0]?.message).toMatch(
      /move detail into references/u
    );
  });

  it("reads where the body starts", () => {
    expect(parseFrontmatter(SKILL)?.bodyLine).toBe(5);
    expect(parseFrontmatter("---\nname: x\n")).toBeNull();
  });
});

describe("checkLinks", () => {
  const files = new Set([
    ".agents/skills/orcanva-demo/references/gates.md",
    "lib/export/zip.test.ts",
  ]);
  const exists = (repoPath: string) => files.has(repoPath);

  it("resolves relative links from the file's folder", () => {
    const text = [
      "[gates](references/gates.md#coverage) and [zip](../../../lib/export/zip.test.ts)",
      "[site](https://www.orcanva.app) and [top](#rules) are not files",
      "```",
      "[in code](nowhere.md)",
      "```",
    ].join("\n");
    expect(checkLinks(FILE, text, exists)).toEqual({
      checked: 2,
      problems: [],
    });
  });

  it("fails a link to a missing file or out of the repo", () => {
    const text = "[gone](references/gone.md)\n[out](../../../../outside.md)";
    expect(checkLinks(FILE, text, exists).problems.map((p) => p.line)).toEqual([
      1, 2,
    ]);
    expect(relativeLinks(text).map((link) => link.target)).toEqual([
      "references/gone.md",
      "../../../../outside.md",
    ]);
  });
});

describe("checkRules", () => {
  it("counts the rules and needs a citation on each", () => {
    const text = [
      "## Rules",
      "",
      "- Cited by a PR. PR #25",
      "- Cited by a commit, `f266245`.",
      "- Cited by its test,",
      "  [zip.test.ts](../../../lib/export/zip.test.ts), on the next line.",
      "- Not cited at all.",
      "  - A sub-bullet is part of its rule.",
      "",
      "## Open questions",
      "",
      "- PNG rotation is the owner's call.",
    ].join("\n");
    const rules = checkRules(FILE, text);
    expect(rules.count).toBe(4);
    expect(rules.shas).toEqual(["f266245"]);
    expect(rules.problems).toEqual([
      {
        file: FILE,
        line: 7,
        message:
          "Rule cites no failure: add a PR, a commit or a link to its test",
      },
    ]);
  });

  it("doesn't let a paragraph after the list cite the last rule", () => {
    const text = [
      "## Rules",
      "- Not cited.",
      "",
      "See [zip.test.ts](../../../lib/export/zip.test.ts) for more.",
    ].join("\n");
    expect(
      checkRules(FILE, text).problems.map((problem) => problem.line)
    ).toEqual([2]);
  });

  it("ignores bullets in code blocks and under other headings", () => {
    const text = [
      "## Rules",
      "```",
      "- not a rule",
      "```",
      "### Detail",
      "- not one",
    ].join("\n");
    expect(checkRules(FILE, text)).toEqual({
      count: 0,
      problems: [],
      shas: [],
    });
  });
});
