// Checks the cross-model "Review" block of pull requests
// (docs/cross-model-review.md).
//
//   pnpm review:check   reads one PR body from $PR_BODY (CI); exits 1 when
//                       the PR is not ready to merge as far as review goes
//   pnpm review:audit   lists every PR with gh and counts how many carry a
//                       valid cross-model review with a PASS verdict
//
// Plain Node runs it (node scripts/check-review-meta.ts), with no tsx and
// no pnpm install, so it imports by relative path with the .ts extension.
import { execFileSync } from "node:child_process";

import { checkReview } from "../lib/review/meta.ts";
import type { ReviewStatus } from "../lib/review/meta.ts";

interface PullRequest {
  number: number;
  title: string;
  state: string;
  body: string | null;
}

const AUDIT_LIMIT = 500;

const log = (message: string) => {
  process.stdout.write(`${message}\n`);
};

const checkOne = () => {
  const result = checkReview(process.env.PR_BODY);
  log(`Review status: ${result.status}`);
  const annotation = result.ok ? "warning" : "error";
  for (const problem of result.problems) {
    // GitHub Actions turns these lines into annotations on the run
    log(`::${annotation}::${problem}`);
  }
  if (!result.ok) {
    log(
      "Fill in the Review block of the PR body (docs/cross-model-review.md)."
    );
    process.exitCode = 1;
  }
};

const audit = () => {
  const json = execFileSync(
    "gh",
    [
      "pr",
      "list",
      "--state",
      "all",
      "--limit",
      String(AUDIT_LIMIT),
      "--json",
      "number,title,state,body",
    ],
    { encoding: "utf-8" }
  );
  const pulls = JSON.parse(json) as PullRequest[];
  const counts = new Map<ReviewStatus, number>();
  for (const pull of pulls) {
    const { status } = checkReview(pull.body);
    counts.set(status, (counts.get(status) ?? 0) + 1);
    log(`#${pull.number}\t${pull.state}\t${status}\t${pull.title}`);
  }
  const reviewed = counts.get("reviewed") ?? 0;
  log("");
  log(
    `By status: ${[...counts].map(([status, count]) => `${status} ${count}`).join(", ")}`
  );
  log(`Cross-model reviewed with PASS: ${reviewed} / ${pulls.length} PRs`);
};

if (process.argv.includes("--audit")) {
  audit();
} else {
  checkOne();
}
