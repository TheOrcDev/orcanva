// Plan 05 (be empirical): coverage floors for lib/, overall and per
// directory, from Vitest's json-summary report. Pure, so tests can feed it
// fixtures; scripts/check-coverage.ts reads the report and runs it. Plain
// Node runs that script, so this file imports nothing.

export interface Count {
  covered: number;
  total: number;
}

// One file's entry in coverage/coverage-summary.json (fields we use)
export interface FileSummary {
  lines: Count;
  branches: Count;
}

export type Metric = "lines" | "branches";
export const METRICS: readonly Metric[] = ["lines", "branches"];

// Points of slack under the measured percent, so a few untested lines
// (server-only code the Node runner can't reach) don't fail CI
export const SLACK = 1;

export interface Floor {
  // Percent measured at the baseline, to 2 decimals; null when there was
  // nothing to measure (0 of 0 branches), which gets no floor
  measured: number | null;
  // The lowest percent allowed: the measured value rounded down, less
  // SLACK, never under 0; null with no measurement
  floor: number | null;
}

/** The floor for a measured percent; null measures give none. */
export const floorFor = (measured: number | null): number | null =>
  measured === null ? null : Math.max(0, Math.floor(measured) - SLACK);

export type Floors = Record<Metric, Floor>;

export interface CoverageConfig {
  baseline: string;
  rule: string;
  total: Floors;
  // By directory: "lib/collab", or "lib" for files directly in lib/
  directories: Record<string, Floors>;
}

export interface Area {
  files: number;
  // Files with lines but none run by any test
  untested: string[];
  lines: Count;
  branches: Count;
}

export interface CoverageGate {
  name: string;
  measured: string;
  threshold: string;
  failing: string[];
}

/** "lib/collab/positions.ts" → "lib/collab"; "lib/site.ts" → "lib". */
export const directoryOf = (file: string): string => {
  const parts = file.split("/");
  return parts.length > 2 ? `${parts[0]}/${parts[1]}` : (parts[0] ?? "");
};

export const percent = ({ covered, total }: Count): number =>
  total === 0 ? 100 : Math.round((covered / total) * 10_000) / 100;

/** A percent for the scorecard; 0 of 0 was never measured, so not 100%. */
export const shown = (count: Count): string =>
  count.total === 0 ? "none (0 of 0)" : `${percent(count)}%`;

const add = (into: Count, from: Count) => {
  into.covered += from.covered;
  into.total += from.total;
};

const emptyArea = (): Area => ({
  branches: { covered: 0, total: 0 },
  files: 0,
  lines: { covered: 0, total: 0 },
  untested: [],
});

/** Coverage summed by directory and overall. `files` are repo-relative. */
export const summarize = (
  files: ReadonlyMap<string, FileSummary>
): { total: Area; directories: Map<string, Area> } => {
  const total = emptyArea();
  const directories = new Map<string, Area>();
  for (const [file, summary] of files) {
    const area = directories.get(directoryOf(file)) ?? emptyArea();
    directories.set(directoryOf(file), area);
    for (const target of [area, total]) {
      target.files += 1;
      add(target.lines, summary.lines);
      add(target.branches, summary.branches);
      if (summary.lines.total > 0 && summary.lines.covered === 0) {
        target.untested.push(file);
      }
    }
  }
  return { directories, total };
};

/** A floor for every metric that had something to measure. A metric with
 * 0 of 0 (a directory without branches) gets none: its first branch,
 * partly tested, would otherwise fail a 100% floor. */
export const floorsOf = (area: Area): Floors => {
  const floors = {} as Floors;
  for (const metric of METRICS) {
    const measured = area[metric].total === 0 ? null : percent(area[metric]);
    floors[metric] = { floor: floorFor(measured), measured };
  }
  return floors;
};

const shortfalls = (name: string, area: Area, floors: Floors): string[] =>
  METRICS.flatMap((metric) => {
    const { floor, measured } = floors[metric];
    const value = percent(area[metric]);
    return floor !== null && value < floor
      ? [
          `${name}: ${metric} ${value}%, under the ${floor}% floor (measured ${measured}%)`,
        ]
      : [];
  });

const describe = (area: Area): string =>
  METRICS.map((metric) => `${metric} ${percent(area[metric])}%`).join(", ");

/** Every floor over one coverage report. */
export const runCoverageGates = (
  files: ReadonlyMap<string, FileSummary>,
  config: CoverageConfig
): CoverageGate[] => {
  const { directories, total } = summarize(files);
  const overall: CoverageGate = {
    failing: shortfalls("lib/", total, config.total),
    measured: `${describe(total)} (${total.files} files, ${total.untested.length} run by no test)`,
    name: "lib/ coverage, overall",
    threshold: METRICS.map(
      (metric) => `${metric} ≥ ${config.total[metric].floor ?? "none"}%`
    ).join(", "),
  };
  if (total.files === 0) {
    overall.failing.push("the coverage report lists no files under lib/");
  }

  const failing: string[] = [];
  for (const [name, area] of [...directories].toSorted(([a], [b]) =>
    a.localeCompare(b)
  )) {
    const floors = config.directories[name];
    if (floors) {
      failing.push(...shortfalls(name, area, floors));
    } else {
      failing.push(
        `${name}: no floor yet (${describe(area)}); add one measured from this run`
      );
    }
  }
  for (const name of Object.keys(config.directories)) {
    if (!directories.has(name)) {
      failing.push(`${name}: has a floor but no files; remove its floor`);
    }
  }
  const perDirectory: CoverageGate = {
    failing,
    measured: `${directories.size} directories`,
    name: "lib/ coverage, each directory",
    threshold: "each at or over its floor (scripts/coverage-floors.json)",
  };
  return [overall, perDirectory];
};

/** The config this report would give: what `--print-floors` writes. */
export const measuredConfig = (
  files: ReadonlyMap<string, FileSummary>,
  baseline: string,
  rule: string
): CoverageConfig => {
  const { directories, total } = summarize(files);
  return {
    baseline,
    directories: Object.fromEntries(
      [...directories]
        .toSorted(([a], [b]) => a.localeCompare(b))
        .map(([name, area]) => [name, floorsOf(area)])
    ),
    rule,
    total: floorsOf(total),
  };
};

/** Each directory's numbers, lowest lines first, then what failed. */
export const coverageScorecard = (
  files: ReadonlyMap<string, FileSummary>,
  gates: readonly CoverageGate[]
): string => {
  const { directories } = summarize(files);
  const rows = [...directories]
    .toSorted(([, a], [, b]) => percent(a.lines) - percent(b.lines))
    .map(
      ([name, area]) =>
        `| ${name} | ${area.files} | ${area.untested.length} | ${shown(area.lines)} | ${shown(area.branches)} |`
    );
  const results = gates.map(
    (gate) =>
      `| ${gate.name} | ${gate.measured} | ${gate.threshold} | ${gate.failing.length === 0 ? "pass" : `FAIL (${gate.failing.length})`} |`
  );
  const failures = gates.flatMap((gate) =>
    gate.failing.map((line) => `- ${gate.name}: ${line}`)
  );
  return [
    "| Gate | Measured | Threshold | Result |",
    "| --- | --- | --- | --- |",
    ...results,
    "",
    "| Directory | Files | Run by no test | Lines | Branches |",
    "| --- | --: | --: | --: | --: |",
    ...rows,
    ...(failures.length > 0 ? ["", "Failing:", ...failures] : []),
  ].join("\n");
};
