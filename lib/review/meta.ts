// Reads the "Review" block of a pull request body and decides whether the
// change was reviewed by a different model family than the one that wrote it.
// The rules live in docs/cross-model-review.md; CI runs this on every PR
// through scripts/check-review-meta.ts.

export type ModelFamily = "claude" | "gemini" | "openai" | "human";

export type ReviewStatus =
  | "reviewed"
  | "unreviewed"
  | "pending"
  | "not-pass"
  | "invalid";

export interface ReviewCheck {
  status: ReviewStatus;
  /** True when the PR may merge as far as review is concerned. */
  ok: boolean;
  authorFamily?: ModelFamily;
  reviewerFamily?: ModelFamily;
  problems: string[];
}

type Field = "author" | "reviewer" | "verdict";
type Verdict = "pass" | "not-pass" | "pending";

const FAMILY_PATTERNS: readonly (readonly [ModelFamily, RegExp])[] = [
  ["claude", /\b(?:claude|opus|sonnet|haiku|fable)\b/iu],
  ["gemini", /\b(?:gemini|neon|carbon|hydrogen)\b/iu],
  ["openai", /\b(?:gpt|codex|openai)\b/iu],
  ["human", /\bhuman\b/iu],
];

const HTML_COMMENT = /<!--[\s\S]*?-->/gu;
const LINE_BREAK = /\r?\n/u;
const LIST_MARKER = /^\s*(?:[-*+]|\d+\.)\s+/u;
const EMPHASIS = /\*\*|__/gu;
const FIELD_LINE =
  /^(?<label>author model|reviewer model|verdict)\s*:\s*(?<value>.*)$/iu;
const UNREVIEWED = /^(?:unreviewed|none)$/iu;
const NOT_PASS = /^not[\s_-]+pass\b/iu;
const PASS = /^pass\b/iu;
const PENDING = /^(?:pending)?$/iu;

const FIELD_BY_LABEL: Record<string, Field> = {
  "author model": "author",
  "reviewer model": "reviewer",
  verdict: "verdict",
};

const FIELD_LABEL: Record<Field, string> = {
  author: "Author model",
  reviewer: "Reviewer model",
  verdict: "Verdict",
};

/**
 * The model family a name belongs to, or undefined when the name matches no
 * family or more than one (an ambiguous name is not a review record).
 */
export const modelFamily = (name: string): ModelFamily | undefined => {
  const matches = FAMILY_PATTERNS.filter(([, pattern]) => pattern.test(name));
  if (matches.length !== 1) {
    return undefined;
  }
  return matches[0][0];
};

const readFields = (
  body: string
): { fields: Partial<Record<Field, string>>; duplicates: Field[] } => {
  const fields: Partial<Record<Field, string>> = {};
  const duplicates: Field[] = [];
  const lines = body.replaceAll(HTML_COMMENT, "").split(LINE_BREAK);
  for (const line of lines) {
    const plain = line.replace(LIST_MARKER, "").replaceAll(EMPHASIS, "").trim();
    const groups = FIELD_LINE.exec(plain)?.groups;
    if (!groups) {
      continue;
    }
    const field = FIELD_BY_LABEL[groups.label.toLowerCase()];
    if (field in fields) {
      duplicates.push(field);
      continue;
    }
    fields[field] = groups.value.trim();
  }
  return { duplicates, fields };
};

const readVerdict = (text = ""): Verdict | undefined => {
  if (NOT_PASS.test(text)) {
    return "not-pass";
  }
  if (PASS.test(text)) {
    return "pass";
  }
  if (PENDING.test(text)) {
    return "pending";
  }
  return undefined;
};

interface ParsedReview {
  author: string;
  reviewer: string;
  verdictText: string | undefined;
  authorFamily: ModelFamily | undefined;
  reviewerFamily: ModelFamily | undefined;
  unreviewed: boolean;
  verdict: Verdict | undefined;
}

const parseReview = (fields: Partial<Record<Field, string>>): ParsedReview => {
  const author = fields.author ?? "";
  const reviewer = fields.reviewer ?? "";
  const unreviewed = UNREVIEWED.test(reviewer);
  return {
    author,
    authorFamily: modelFamily(author),
    reviewer,
    reviewerFamily: unreviewed ? undefined : modelFamily(reviewer),
    unreviewed,
    verdict: readVerdict(fields.verdict),
    verdictText: fields.verdict,
  };
};

/** Every rule a filled-in review block breaks, in reading order. */
const ruleProblems = (review: ParsedReview): string[] => {
  const problems: string[] = [];
  if (!review.authorFamily) {
    problems.push(
      `Unknown author model "${review.author}": name one model (Claude, Gemini, GPT) or "human"`
    );
  }
  if (!(review.unreviewed || review.reviewerFamily)) {
    problems.push(
      `Unknown reviewer model "${review.reviewer}": name one model (Claude, Gemini, GPT), "human" or "unreviewed"`
    );
  }
  if (!review.verdict) {
    problems.push(
      `Verdict "${review.verdictText}" must be PASS, NOT PASS or pending`
    );
  }
  const sameFamily =
    review.authorFamily !== undefined &&
    review.authorFamily === review.reviewerFamily;
  if (sameFamily) {
    problems.push(
      `Author and reviewer are both ${review.authorFamily}: a different model family must review`
    );
  }
  const verdictWithoutReviewer =
    review.unreviewed &&
    review.verdict !== undefined &&
    review.verdict !== "pending";
  if (verdictWithoutReviewer) {
    problems.push('An "unreviewed" PR cannot have a review verdict');
  }
  return problems;
};

const outcome = (review: ParsedReview): ReviewCheck => {
  const { authorFamily, reviewerFamily } = review;
  if (review.unreviewed) {
    return {
      authorFamily,
      ok: true,
      problems: ["Marked unreviewed: no second model reviewed this change"],
      status: "unreviewed",
    };
  }
  if (review.verdict === "not-pass") {
    return {
      authorFamily,
      ok: false,
      problems: ["The reviewer's verdict is NOT PASS"],
      reviewerFamily,
      status: "not-pass",
    };
  }
  if (review.verdict === "pending") {
    return {
      authorFamily,
      ok: false,
      problems: ["Waiting for the reviewer's verdict (PASS or NOT PASS)"],
      reviewerFamily,
      status: "pending",
    };
  }
  return {
    authorFamily,
    ok: true,
    problems: [],
    reviewerFamily,
    status: "reviewed",
  };
};

export const checkReview = (body: string | null | undefined): ReviewCheck => {
  const { fields, duplicates } = readFields(body ?? "");
  const missing: string[] = duplicates.map(
    (field) => `"${FIELD_LABEL[field]}:" appears more than once`
  );
  if (fields.author === undefined) {
    missing.push('Missing "Author model:" line (see the PR template)');
  }
  if (fields.reviewer === undefined) {
    missing.push('Missing "Reviewer model:" line (see the PR template)');
  }
  if (missing.length > 0) {
    return { ok: false, problems: missing, status: "invalid" };
  }

  const review = parseReview(fields);
  const problems = ruleProblems(review);
  if (problems.length > 0) {
    return {
      authorFamily: review.authorFamily,
      ok: false,
      problems,
      reviewerFamily: review.reviewerFamily,
      status: "invalid",
    };
  }
  return outcome(review);
};
