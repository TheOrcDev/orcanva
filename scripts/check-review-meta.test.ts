import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const ROOT = new URL("../", import.meta.url);
const SCRIPT = new URL("scripts/check-review-meta.ts", ROOT).pathname;
const PINNED_ACTION = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}(?:\s|$)/u;
const BASE_CHECKOUT =
  /ref: \$\{\{ github\.event\.pull_request\.base\.sha \}\}/u;
const CHECKOUT_STEP = /uses: actions\/checkout@/gu;
const USES_LINE = /^\s*(?:-\s+)?uses:\s*(?<action>\S.*)$/gmu;

const body = (verdict: string, reviewer = "Gemini 4 Neon") =>
  [
    "## Review",
    "- Author model: Claude Opus 5.5",
    `- Reviewer model: ${reviewer}`,
    `- Verdict: ${verdict}`,
  ].join("\n");

// Runs the CLI the way CI does: plain Node, no tsx, body in PR_BODY
const runCheck = (prBody: string) =>
  spawnSync(process.execPath, [SCRIPT], {
    encoding: "utf-8",
    env: { ...process.env, PR_BODY: prBody },
  });

const workflow = (name: string) =>
  readFileSync(new URL(`.github/workflows/${name}`, ROOT), "utf-8");

describe("check-review-meta CLI on plain Node", () => {
  it("exits 0 on a cross-model PASS", () => {
    const run = runCheck(body("PASS"));
    expect(run.stderr).not.toContain("Error");
    expect(run.stdout).toContain("Review status: reviewed");
    expect(run.status).toBe(0);
  });

  it("exits 1 with an error annotation while the verdict is pending", () => {
    const run = runCheck(body("pending"));
    expect(run.stdout).toContain("::error::Waiting for the reviewer's verdict");
    expect(run.status).toBe(1);
  });

  it("exits 0 with a warning annotation when marked unreviewed", () => {
    const run = runCheck(body("pending", "unreviewed (no second model)"));
    expect(run.stdout).toContain("::warning::Marked unreviewed");
    expect(run.status).toBe(0);
  });

  it("exits 1 when PR_BODY is empty", () => {
    const run = runCheck("");
    expect(run.stdout).toContain('::error::Missing a "## Review" section');
    expect(run.status).toBe(1);
  });
});

describe("review workflow", () => {
  const review = workflow("review.yml");

  it("runs the base branch's checker without installing packages", () => {
    expect(review).toMatch(BASE_CHECKOUT);
    expect(review).toContain("run: node scripts/check-review-meta.ts");
    expect(review).not.toContain("pnpm install");
  });

  it("checks out only the base branch, never the PR head", () => {
    expect(review).not.toContain("head.sha");
    expect(review.match(CHECKOUT_STEP)).toHaveLength(1);
  });

  it("re-runs when a draft is marked ready for review", () => {
    expect(review).toContain("ready_for_review");
  });

  it("pins every action in the new workflows to a commit SHA", () => {
    for (const name of ["ci.yml", "review.yml"]) {
      const actions = [...workflow(name).matchAll(USES_LINE)].map(
        (match) => match.groups?.action ?? ""
      );
      expect(actions.length, name).toBeGreaterThan(0);
      for (const action of actions) {
        expect(action, `${name}: ${action}`).toMatch(PINNED_ACTION);
      }
    }
  });
});
