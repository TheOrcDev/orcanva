// Reads the "## Review" section of a pull request body and decides whether
// the change was reviewed by a different model family than the one that
// wrote it. The rules live in docs/cross-model-review.md; CI runs this on
// every PR through scripts/check-review-meta.ts.
//
// Imports nothing, so CI can run it with plain Node (no pnpm install).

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

// One entry per family. A name is split into lowercase letter-and-digit
// tokens, so "claude_opus_5", "gemini-4-neon-high", "claude5" and "o3" all
// match, and a token like "neonate" does not.
const FAMILY_TOKENS: readonly (readonly [ModelFamily, RegExp])[] = [
  ["claude", /^(?:claude|opus|sonnet|haiku|fable)\d*$/u],
  ["gemini", /^(?:gemini|neon|carbon|hydrogen)\d*$/u],
  ["openai", /^(?:gpt|codex|openai|o\d+)\d*$/u],
  ["human", /^human$/u],
];

const HTML_COMMENT = /<!--[\s\S]*?-->/gu;
const LINE_BREAK = /\r?\n/u;
const FENCE = /^\s{0,3}(?<marker>`{3,}|~{3,})/u;
const HEADING = /^\s{0,3}(?<hashes>#{1,6})\s+(?<text>.*?)\s*#*\s*$/u;
const REVIEW_HEADING = /^review(?:\s+block)?$/iu;
const LIST_MARKER = /^\s*(?:[-*+]|\d+\.)\s+/u;
// Backticks and asterisks anywhere, underscores only when they wrap text
// (so "claude_opus_5" keeps its underscores but "_PASS_" loses them).
const INLINE_MARKUP = /[`*]|(?<![\p{L}\p{N}])_+|_+(?![\p{L}\p{N}])/gu;
const FIELD_LINE =
  /^(?<label>author model|reviewer model|verdict)\s*:\s*(?<value>.*)$/iu;
// "name (note)": the note is free text and never counts as part of the name
const NAME_AND_NOTE = /^(?<name>[^()]*?)\s*(?:\((?<note>[^()]*)\))?$/u;
const TOKEN_SEPARATOR = /[^\p{L}\p{N}]+/u;
const UNREVIEWED = /^(?:unreviewed|none)$/iu;
const NOT_PASS = /^not[\s_-]+pass$/iu;
const PASS = /^pass$/iu;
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

const stripMarkup = (text: string): string =>
  text.replaceAll(INLINE_MARKUP, "").trim();

/** Splits "Claude Opus 5.5 (fixed the Neon DB)" into name and note. */
const splitNote = (value: string): { name: string; note?: string } => {
  const groups = NAME_AND_NOTE.exec(value.trim())?.groups;
  if (!groups) {
    return { name: value.trim() };
  }
  const note = groups.note?.trim();
  return note ? { name: groups.name, note } : { name: groups.name };
};

/**
 * The model family a name belongs to, or undefined when the name matches no
 * family or more than one (an ambiguous name is not a review record). A note
 * in parentheses after the name is ignored.
 */
export const modelFamily = (value: string): ModelFamily | undefined => {
  const tokens = splitNote(value)
    .name.toLowerCase()
    .split(TOKEN_SEPARATOR)
    .filter(Boolean);
  const families = new Set<ModelFamily>();
  for (const token of tokens) {
    for (const [family, pattern] of FAMILY_TOKENS) {
      if (pattern.test(token)) {
        families.add(family);
      }
    }
  }
  if (families.size !== 1) {
    return undefined;
  }
  return [...families][0];
};

/**
 * The lines under each "## Review" heading (any level, also "Review block"),
 * up to the next heading of the same or a higher level. HTML comments and
 * fenced code blocks are skipped, so a quoted example never counts.
 */
const reviewSections = (body: string): string[][] => {
  const sections: string[][] = [];
  let current: string[] | undefined;
  let currentLevel = 0;
  let fence: string | undefined;
  for (const line of body.replaceAll(HTML_COMMENT, "").split(LINE_BREAK)) {
    const marker = FENCE.exec(line)?.groups?.marker;
    if (fence) {
      const closes =
        marker !== undefined &&
        marker[0] === fence[0] &&
        marker.length >= fence.length;
      if (closes) {
        fence = undefined;
      }
      continue;
    }
    if (marker) {
      fence = marker;
      continue;
    }
    const heading = HEADING.exec(line)?.groups;
    if (!heading) {
      current?.push(line);
      continue;
    }
    const level = heading.hashes.length;
    if (REVIEW_HEADING.test(stripMarkup(heading.text))) {
      current = [];
      currentLevel = level;
      sections.push(current);
    } else if (current && level <= currentLevel) {
      current = undefined;
    }
  }
  return sections;
};

const readFields = (
  lines: string[]
): { fields: Partial<Record<Field, string>>; duplicates: Field[] } => {
  const fields: Partial<Record<Field, string>> = {};
  const duplicates: Field[] = [];
  for (const line of lines) {
    const plain = stripMarkup(line.replace(LIST_MARKER, ""));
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

/** PASS, NOT PASS or pending, optionally with a note in parentheses. */
const readVerdict = (text = ""): Verdict | undefined => {
  const { name } = splitNote(text);
  if (NOT_PASS.test(name)) {
    return "not-pass";
  }
  if (PASS.test(name)) {
    return "pass";
  }
  if (PENDING.test(name)) {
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
  authorNote: string | undefined;
  reviewerNote: string | undefined;
  unreviewed: boolean;
  verdict: Verdict | undefined;
}

const parseReview = (fields: Partial<Record<Field, string>>): ParsedReview => {
  const author = fields.author ?? "";
  const reviewer = fields.reviewer ?? "";
  const reviewerName = splitNote(reviewer);
  const unreviewed = UNREVIEWED.test(reviewerName.name);
  return {
    author,
    authorFamily: modelFamily(author),
    authorNote: splitNote(author).note,
    reviewer,
    reviewerFamily: unreviewed ? undefined : modelFamily(reviewer),
    reviewerNote: reviewerName.note,
    unreviewed,
    verdict: readVerdict(fields.verdict),
    verdictText: fields.verdict,
  };
};

/**
 * A human may review another human, but only when both are named and the
 * names differ; anything else in one family is the author reviewing itself.
 */
const sameFamilyProblem = (review: ParsedReview): string | undefined => {
  const family = review.authorFamily;
  if (family === undefined || family !== review.reviewerFamily) {
    return undefined;
  }
  if (family !== "human") {
    return `Author and reviewer are both ${family}: a different model family must review`;
  }
  const author = review.authorNote?.toLowerCase();
  const reviewer = review.reviewerNote?.toLowerCase();
  if (author && reviewer && author !== reviewer) {
    return undefined;
  }
  return 'Two humans: name each one, like "human (Alice)" and "human (Bob)", and they must be different people';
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
      `Verdict "${review.verdictText}" must be PASS, NOT PASS or pending, optionally followed by a note in parentheses`
    );
  }
  const sameFamily = sameFamilyProblem(review);
  if (sameFamily) {
    problems.push(sameFamily);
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

const sectionProblems = (sections: string[][]): string[] => {
  if (sections.length === 0) {
    return ['Missing a "## Review" section (see the PR template)'];
  }
  if (sections.length > 1) {
    return [
      `Found ${sections.length} "## Review" sections: keep one (quote examples in a code block)`,
    ];
  }
  return [];
};

export const checkReview = (body: string | null | undefined): ReviewCheck => {
  const sections = reviewSections(body ?? "");
  const sectionIssues = sectionProblems(sections);
  if (sectionIssues.length > 0) {
    return { ok: false, problems: sectionIssues, status: "invalid" };
  }

  const { fields, duplicates } = readFields(sections[0]);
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
