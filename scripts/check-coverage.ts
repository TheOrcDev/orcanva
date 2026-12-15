// Coverage floors for lib/ (plan 05, be empirical).
//
//   pnpm test:coverage && pnpm coverage:check   prints each directory's
//       coverage and exits 1 when lib/ or any directory falls under its
//       floor (scripts/coverage-floors.json)
//   node scripts/check-coverage.ts --print-floors <commit>
//       prints the floors this report would give, to review and commit
//
// Plain Node runs this, so it imports by relative path with .ts.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";

import {
  coverageScorecard,
  measuredConfig,
  runCoverageGates,
} from "../lib/quality/coverage-gates.ts";
import type {
  CoverageConfig,
  FileSummary,
} from "../lib/quality/coverage-gates.ts";

const ROOT = path.join(import.meta.dirname, "..");
const REPORT = path.join(ROOT, "coverage", "coverage-summary.json");
const CONFIG = path.join(import.meta.dirname, "coverage-floors.json");
const RULE =
  "Each floor is 1 point under the percent measured at the baseline, rounded down to a whole percent and never under 0; a metric with nothing to measure (0 of 0) gets no floor until it is measured again. Lower one only in a reviewed PR that says which tests went and why; raise them by measuring again.";

const log = (message: string) => {
  process.stdout.write(`${message}\n`);
};

const readReport = (): Map<string, FileSummary> => {
  if (!existsSync(REPORT)) {
    log(`No coverage report at ${REPORT}: run pnpm test:coverage first.`);
    process.exit(1);
  }
  const report = JSON.parse(readFileSync(REPORT, "utf-8")) as Record<
    string,
    FileSummary
  >;
  const files = new Map<string, FileSummary>();
  for (const [file, summary] of Object.entries(report)) {
    if (file !== "total") {
      files.set(path.relative(ROOT, file).split(path.sep).join("/"), summary);
    }
  }
  return files;
};

const main = () => {
  const files = readReport();
  const printAt = process.argv.indexOf("--print-floors");
  if (printAt !== -1) {
    const baseline = process.argv[printAt + 1] ?? "unknown";
    log(JSON.stringify(measuredConfig(files, baseline, RULE), null, 2));
    return;
  }
  const config = JSON.parse(readFileSync(CONFIG, "utf-8")) as CoverageConfig;
  const gates = runCoverageGates(files, config);
  const table = coverageScorecard(files, gates);
  log(table);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Coverage\n\n${table}\n`
    );
  }
  if (gates.some((gate) => gate.failing.length > 0)) {
    process.exit(1);
  }
};

main();
