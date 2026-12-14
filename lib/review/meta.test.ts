import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { checkReview, modelFamily } from "@/lib/review/meta";

const FENCE = "```";

const reviewLines = (author: string, reviewer: string, verdict?: string) => [
  `- Author model: ${author}`,
  `- Reviewer model: ${reviewer}`,
  ...(verdict === undefined ? [] : [`- Verdict: ${verdict}`]),
];

const block = (author: string, reviewer: string, verdict?: string) =>
  [
    "## What and why",
    "",
    "Some change.",
    "",
    "## Review",
    "",
    ...reviewLines(author, reviewer, verdict),
  ].join("\n");

const quoted = (marker: string) => [
  marker,
  ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "PASS"),
  marker,
];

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

  it("reads underscore and compact model ids", () => {
    expect(modelFamily("claude_opus_5")).toBe("claude");
    expect(modelFamily("gemini_4_neon")).toBe("gemini");
    expect(modelFamily("claude5")).toBe("claude");
    expect(modelFamily("gemini4")).toBe("gemini");
    expect(modelFamily("o3")).toBe("openai");
    expect(modelFamily("o4-mini")).toBe("openai");
  });

  it("ignores a note in parentheses after the name", () => {
    expect(modelFamily("Claude Opus 5.5 (Neon DB fix)")).toBe("claude");
    expect(modelFamily("Gemini 4 Neon (reviewed the Claude PR)")).toBe(
      "gemini"
    );
  });

  it("refuses unknown and ambiguous names", () => {
    expect(modelFamily("<model>")).toBeUndefined();
    expect(modelFamily("CodeRabbit")).toBeUndefined();
    expect(modelFamily("neonate")).toBeUndefined();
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

  it("rejects a body with no review section", () => {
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
    for (const verdict of ["LGTM", "PASS? No, NOT PASS", "pass-failed"]) {
      const result = checkReview(
        block("Claude Opus 5.5", "Gemini 4 Neon", verdict)
      );
      expect(result.status, verdict).toBe("invalid");
      expect(result.ok, verdict).toBe(false);
    }
  });

  it("reads a verdict wrapped in code or emphasis", () => {
    for (const verdict of ["`PASS`", "*PASS*", "_PASS_", "**PASS**"]) {
      expect(
        checkReview(block("Claude Opus 5.5", "Gemini 4 Neon", verdict)).status,
        verdict
      ).toBe("reviewed");
    }
  });

  it("allows a note after pending and unreviewed", () => {
    expect(
      checkReview(
        block("Claude Opus 5.5", "Gemini 4 Neon", "pending (waiting on Neon)")
      ).status
    ).toBe("pending");
    expect(
      checkReview(block("human", "unreviewed (no second model)")).status
    ).toBe("unreviewed");
    expect(
      checkReview(block("Claude Opus 5.5", "unreviewed (Claude offline)"))
        .status
    ).toBe("unreviewed");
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

  it("lets one named human review another, but not themselves", () => {
    expect(
      checkReview(block("human (Alice)", "human (Bob)", "PASS")).status
    ).toBe("reviewed");
    for (const [author, reviewer] of [
      ["human", "human"],
      ["human (Alice)", "human"],
      ["human (Alice)", "human (alice)"],
    ]) {
      const result = checkReview(block(author, reviewer, "PASS"));
      expect(result.status, `${author} / ${reviewer}`).toBe("invalid");
      expect(result.problems.join(" ")).toContain("Two humans");
    }
  });

  it("reads bold labels and ignores lines inside HTML comments", () => {
    const body = [
      "## Review",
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

  it("reads Windows line endings", () => {
    const body = block("Claude Opus 5.5", "Gemini 4 Neon", "PASS").replaceAll(
      "\n",
      "\r\n"
    );
    expect(checkReview(body).status).toBe("reviewed");
  });

  it("rejects a field that appears twice", () => {
    const body = `${block("Claude Opus 5.5", "Gemini 4 Neon", "PASS")}\n- Verdict: NOT PASS`;
    const result = checkReview(body);
    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toContain("more than once");
  });
});

describe("checkReview reads only the Review section", () => {
  it("does not take a PASS from a quoted example outside the section", () => {
    for (const marker of [FENCE, "~~~~"]) {
      const body = ["## What and why", "", ...quoted(marker)].join("\n");
      const result = checkReview(body);
      expect(result.status, marker).toBe("invalid");
      expect(result.ok, marker).toBe(false);
    }
  });

  it("does not count a quoted example against the real section", () => {
    const body = [
      "## What and why",
      "",
      "The block looks like this:",
      ...quoted(FENCE),
      "",
      "## Review",
      "",
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "pending"),
    ].join("\n");
    expect(checkReview(body).status).toBe("pending");
  });

  it("ignores field lines before the section and after it ends", () => {
    const body = [
      "## Proof",
      "- Verdict: PASS (from an older run)",
      "## Review",
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "pending"),
      "## Notes",
      "- Verdict: PASS",
    ].join("\n");
    expect(checkReview(body).status).toBe("pending");
  });

  it("ignores a fenced example inside the section", () => {
    const body = [
      "## Review",
      ...quoted(FENCE),
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "NOT PASS"),
    ].join("\n");
    expect(checkReview(body).status).toBe("not-pass");
  });

  it("reads a Review section under a different heading level", () => {
    const body = [
      "# Change",
      "### Review block",
      ...reviewLines("Gemini 4 Neon", "Claude Opus 5.5", "PASS"),
    ].join("\n");
    expect(checkReview(body).status).toBe("reviewed");
  });

  it("rejects two Review sections", () => {
    const body = [
      block("Claude Opus 5.5", "Gemini 4 Neon", "pending"),
      "## Review",
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "PASS"),
    ].join("\n");
    const result = checkReview(body);
    expect(result.status).toBe("invalid");
    expect(result.problems.join(" ")).toContain("2");
  });
});

describe("checkReview follows CommonMark fences and comments", () => {
  it("does not treat an inline code span as a fence", () => {
    const body = [
      "```code``` is an inline span, not a fence.",
      "## Review",
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "PASS"),
    ].join("\n");
    expect(checkReview(body).status).toBe("reviewed");
  });

  it("does not let a comment opened inside a code block hide the section", () => {
    const body = [
      FENCE,
      "<!-- an HTML comment example that never closes",
      FENCE,
      "## Review",
      "<!-- Rules: docs/cross-model-review.md -->",
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "PASS"),
    ].join("\n");
    expect(checkReview(body).status).toBe("reviewed");
  });

  it("does not close a fence on a line with an info string", () => {
    const body = [
      "## Review",
      FENCE,
      `${FENCE}md`,
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "PASS"),
      FENCE,
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "pending"),
    ].join("\n");
    expect(checkReview(body).status).toBe("pending");
  });

  it("still closes a fence with trailing spaces", () => {
    const body = [
      FENCE,
      "quoted",
      `${FENCE}   `,
      "## Review",
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "PASS"),
    ].join("\n");
    expect(checkReview(body).status).toBe("reviewed");
  });

  it("skips a comment block that closes on a later line", () => {
    const body = [
      "## Review",
      "<!-- start",
      "- Verdict: PASS",
      "end --> - Author model: Claude Opus 5.5",
      "- Reviewer model: Gemini 4 Neon",
      "- Verdict: pending",
    ].join("\n");
    expect(checkReview(body).status).toBe("pending");
  });
});

describe("checkReview reads a lone <!-- mid-line as text", () => {
  it("does not let <!-- in inline code hide the rest of the body", () => {
    const body = [
      "## What and why",
      "An unclosed `<!--` inside a code block no longer hides the heading.",
      "## Review",
      ...reviewLines("Claude Opus 5.5", "Gemini 4 Neon", "pending"),
    ].join("\n");
    expect(checkReview(body).status).toBe("pending");
  });

  it("still strips a complete comment in the middle of a line", () => {
    const body = [
      "## Review",
      "- Author model: Claude Opus 5.5 <!-- Gemini 4 Neon -->",
      "- Reviewer model: Gemini 4 Neon",
      "- Verdict: PASS",
    ].join("\n");
    expect(checkReview(body).status).toBe("reviewed");
  });
});

describe("checkReview notes", () => {
  it("accepts nested and several notes after a value", () => {
    for (const verdict of [
      "PASS (fixed F1 (code blocks))",
      "PASS (round 2) (3 findings closed)",
    ]) {
      expect(
        checkReview(block("Claude Opus 5.5", "Gemini 4 Neon", verdict)).status,
        verdict
      ).toBe("reviewed");
    }
    expect(
      checkReview(
        block("Claude Opus 5.5 (wrote it (mostly))", "Gemini 4 Neon", "PASS")
      ).status
    ).toBe("reviewed");
  });

  it("rejects unbalanced notes or text after a note", () => {
    for (const verdict of ["PASS (open", "PASS) closed", "PASS (note) but"]) {
      expect(
        checkReview(block("Claude Opus 5.5", "Gemini 4 Neon", verdict)).status,
        verdict
      ).toBe("invalid");
    }
  });

  it("compares human names ignoring @, case and repeated spaces", () => {
    for (const [author, reviewer] of [
      ["human (@alice)", "human (Alice)"],
      ["human (Alice  Smith)", "human (alice smith)"],
    ]) {
      const result = checkReview(block(author, reviewer, "PASS"));
      expect(result.status, `${author} / ${reviewer}`).toBe("invalid");
      expect(result.problems.join(" ")).toContain("Two humans");
    }
    expect(
      checkReview(block("human (@alice)", "human (@bob)", "PASS")).status
    ).toBe("reviewed");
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
