import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  METRICS,
  coverageScorecard,
  directoryOf,
  floorsOf,
  measuredConfig,
  percent,
  runCoverageGates,
  summarize,
} from "@/lib/quality/coverage-gates";
import type { CoverageConfig, FileSummary } from "@/lib/quality/coverage-gates";

const file = (lines: number, total: number, branches = lines): FileSummary => ({
  branches: { covered: branches, total },
  lines: { covered: lines, total },
});

// lib/collab 90% (18/20), lib/editor 50% (5/10), lib 100% (4/4), and a
// big lib/document (1000/1000), so lib/ overall is 99.32% (1027/1034)
const report = (overrides: Record<string, FileSummary | undefined> = {}) =>
  new Map(
    Object.entries({
      "lib/collab/a.ts": file(10, 10),
      "lib/collab/b.ts": file(8, 10),
      "lib/document/big.ts": file(1000, 1000),
      "lib/editor/c.ts": file(5, 5),
      "lib/editor/d.ts": file(0, 5),
      "lib/site.ts": file(4, 4),
      ...overrides,
    }).flatMap(([name, summary]) => (summary ? [[name, summary] as const] : []))
  );

const config = (): CoverageConfig =>
  measuredConfig(report(), "test", "test rule");

const failures = (files: ReadonlyMap<string, FileSummary>, floors = config()) =>
  runCoverageGates(files, floors).flatMap((gate) => gate.failing);

describe("coverage gates", () => {
  it("groups files by their lib/ directory", () => {
    expect(directoryOf("lib/collab/positions.ts")).toBe("lib/collab");
    expect(directoryOf("lib/editor/deep/x.ts")).toBe("lib/editor");
    expect(directoryOf("lib/site.ts")).toBe("lib");
  });

  it("sums coverage and lists files no test runs", () => {
    const { directories, total } = summarize(report());
    expect(percent(total.lines)).toBe(99.32);
    expect(
      percent(directories.get("lib/editor")?.lines ?? { covered: 0, total: 0 })
    ).toBe(50);
    expect(total.untested).toEqual(["lib/editor/d.ts"]);
    expect(percent({ covered: 0, total: 0 })).toBe(100);
  });

  it("sets each floor at the measured percent, rounded down", () => {
    expect(floorsOf(summarize(report()).total).lines).toEqual({
      floor: 99,
      measured: 99.32,
    });
  });

  it("passes the report its floors were measured from", () => {
    expect(failures(report())).toEqual([]);
    expect(
      coverageScorecard(report(), runCoverageGates(report(), config()))
    ).not.toContain("FAIL");
  });

  it("fails a directory whose tests went, even when lib/ stays over its floor", () => {
    // lib/ goes to 99.13% (over its 99% floor); lib/editor to 41.67%
    expect(failures(report({ "lib/editor/e.ts": file(0, 2) }))).toEqual([
      "lib/editor: lines 41.67%, under the 50% floor (measured 50%)",
      "lib/editor: branches 41.67%, under the 50% floor (measured 50%)",
    ]);
    // One line fewer in lib/collab: lib/ 99.23%, lib/collab 85%
    expect(failures(report({ "lib/collab/b.ts": file(7, 10) }))).toEqual([
      "lib/collab: lines 85%, under the 90% floor (measured 90%)",
      "lib/collab: branches 85%, under the 90% floor (measured 90%)",
    ]);
  });

  it("fails a new directory with no floor, and a floor with no directory", () => {
    expect(failures(report({ "lib/new/x.ts": file(1, 1) }))).toEqual([
      "lib/new: no floor yet (lines 100%, branches 100%); add one measured from this run",
    ]);
    expect(failures(report({ "lib/site.ts": undefined }))).toEqual([
      "lib: has a floor but no files; remove its floor",
    ]);
  });

  it("fails an empty report instead of passing it", () => {
    expect(failures(new Map())).toContain(
      "the coverage report lists no files under lib/"
    );
  });
});

describe("scripts/coverage-floors.json", () => {
  const committed = JSON.parse(
    readFileSync(
      path.join(
        import.meta.dirname,
        "..",
        "..",
        "scripts",
        "coverage-floors.json"
      ),
      "utf-8"
    )
  ) as CoverageConfig;

  // A floor moves only with its measured value: lowering one without a
  // new measurement would hide tests that went
  it("sets every floor at its measured percent, rounded down", () => {
    const all = [
      ["lib/", committed.total],
      ...Object.entries(committed.directories),
    ] as const;
    expect(all.length).toBeGreaterThan(30);
    for (const [name, floors] of all) {
      for (const metric of METRICS) {
        expect(floors[metric].floor, `${name} ${metric}`).toBe(
          Math.floor(floors[metric].measured)
        );
      }
    }
  });
});
