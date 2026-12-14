import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { checkReview, modelFamily } from "@/lib/review/meta";

const block = (author: string, reviewer: string, verdict?: string) =>
  [
    "## What and why",
    "",
    "Some change.",
    "",
    "## Review",
    "",
    `- Author model: ${author}`,
    `- Reviewer model: ${reviewer}`,
    ...(verdict === undefined ? [] : [`- Verdict: ${verdict}`]),
  ].join("\n");

describe("modelFamily", () => {
  it("maps the models we use to their family", () => {
    expect(modelFamily("Claude Opus 5.5")).toBe("claude");
    expect(modelFamily("opus[1m]")).toBe("claude");
    expect(modelFamily("Sonnet 5.5")).toBe("claude");
    expect(modelFamily("Gemini 4 Neon")).toBe("gemini");
    expect(modelFamily("gemini-4-carbon")).toBe("gemini");
    expect(modelFamily("gpt-5 (Codex)")).toBe("openai");
    expect(modelFamily("human")).toBe("human");
  });

  it("refuses unknown and ambiguous names", () => {
    expect(modelFamily("<model>")).toBeUndefined();
    expect(modelFamily("CodeRabbit")).toBeUndefined();
    expect(modelFamily("Claude or Gemini")).toBeUndefined();
  });
});

describe("checkReview", () => {
  it("passes a cross-model review with a PASS verdict, both ways round", () => {
    expect(
      checkReview(block("Claude Opus 5.5", "Gemini 4 Neon", "PASS"))
    ).toEqual({
      authorFamily: "claude",
      ok: true,
      problems: [],
      reviewerFamily: "gemini",
      status: "reviewed",
    });
    expect(
      checkReview(
        block("Gemini 4 Neon", "Claude Opus 5.5", "PASS (3 findings closed)")
      ).status
    ).toBe("reviewed");
  });

  it("rejects a reviewer from the author's own family", () => {
    const sameClaude = checkReview(
      block("Claude Opus 5.5", "Claude Sonnet 5.5", "PASS")
    );
    expect(sameClaude.ok).toBe(false);
    expect(sameClaude.status).toBe("invalid");
    expect(sameClaude.problems.join(" ")).toContain("both claude");

    const sameGemini = checkReview(
      block("Gemini 4 Neon", "gemini-4-carbon", "PASS")
    );
    expect(sameGemini.ok).toBe(false);
    expect(sameGemini.problems.join(" ")).toContain("both gemini");
  });

  it("rejects a body with no review block", () => {
    for (const body of ["", null, undefined, "## Summary\n\nFixes a bug."]) {
      const result = checkReview(body);
      expect(result.status).toBe("invalid");
      expect(result.ok).toBe(false);
    }
  });

  it("holds a PR whose verdict is missing or pending", () => {
    expect(checkReview(block("Claude Opus 5.5", "Gemini 4 Neon")).status).toBe(
      "pending"
    );
    const pending = checkReview(
      block("Claude Opus 5.5", "Gemini 4 Neon", "pending")
    );
    expect(pending.status).toBe("pending");
    expect(pending.ok).toBe(false);
  });

  it("does not read NOT PASS as PASS", () => {
    const result = checkReview(
      block("Claude Opus 5.5", "Gemini 4 Neon", "NOT PASS")
    );
    expect(result.status).toBe("not-pass");
    expect(result.ok).toBe(false);
  });

  it("rejects a verdict that is not PASS, NOT PASS or pending", () => {
    const result = checkReview(
      block("Claude Opus 5.5", "Gemini 4 Neon", "LGTM")
    );
    expect(result.status).toBe("invalid");
  });

  it("accepts an honest unreviewed mark, but not with a verdict", () => {
    const unreviewed = checkReview(block("human", "unreviewed"));
    expect(unreviewed.status).toBe("unreviewed");
    expect(unreviewed.ok).toBe(true);

    expect(
      checkReview(block("Claude Opus 5.5", "unreviewed", "PASS")).status
    ).toBe("invalid");
  });

  it("rejects an unfilled template", () => {
    const result = checkReview(block("<model>", "<model>", "pending"));
    expect(result.status).toBe("invalid");
    expect(result.problems).toHaveLength(2);
  });

  it("lets a human author be reviewed by a model", () => {
    expect(checkReview(block("human", "Gemini 4 Neon", "PASS")).status).toBe(
      "reviewed"
    );
  });

  it("reads bold labels and ignores lines inside HTML comments", () => {
    const body = [
      "<!--",
      "- Author model: Gemini 4 Neon",
      "- Reviewer model: Claude Opus 5.5",
      "- Verdict: PASS",
      "-->",
      "**Author model:** Claude Opus 5.5",
      "* **Reviewer model:** Gemini 4 Neon",
      "1. **Verdict**: PASS",
    ].join("\n");
    expect(checkReview(body)).toMatchObject({
      authorFamily: "claude",
      reviewerFamily: "gemini",
      status: "reviewed",
    });
  });

  it("rejects a field that appears twice", () => {
    const body = `${block("Claude Opus 5.5", "Gemini 4 Neon", "PASS")}\n- Verdict: NOT PASS`;
    const result = checkReview(body);
    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toContain("more than once");
  });
});

describe("the PR template", () => {
  const template = readFileSync(
    new URL("../../.github/pull_request_template.md", import.meta.url),
    "utf-8"
  );

  it("fails the check until it is filled in", () => {
    expect(checkReview(template).status).toBe("invalid");
  });

  it("passes once the models and a PASS verdict are filled in", () => {
    const filled = template
      .replace("- Author model: <model>", "- Author model: Claude Opus 5.5")
      .replace("- Reviewer model: <model>", "- Reviewer model: Gemini 4 Neon");
    expect(checkReview(filled).status).toBe("pending");
    expect(
      checkReview(filled.replace("- Verdict: pending", "- Verdict: PASS"))
        .status
    ).toBe("reviewed");
  });
});
