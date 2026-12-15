// Tailwind v4 finds its own sources: every file in the repo that git doesn't
// ignore, markdown included. A class name quoted in a plan or a doc would then
// ship in the stylesheet, so app/globals.css leaves plans/ and docs/ out.
// Plan 02's ledger quoted 6 deleted classes and brought 3 of them back.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import { describe, expect, it } from "vitest";

const root = import.meta.dirname;
const appDir = path.join(root, "app");

// The compiler and scanner @tailwindcss/postcss runs in `next build`,
// resolved through it so their versions match
const fromPlugin = createRequire(
  createRequire(path.join(root, "package.json")).resolve("@tailwindcss/postcss")
);

interface Source {
  base: string;
  negated: boolean;
  pattern: string;
}

interface Compiler {
  root: "none" | null | { base: string; pattern: string };
  sources: Source[];
}

const { compile } = fromPlugin("@tailwindcss/node") as {
  compile: (
    css: string,
    options: { base: string; onDependency: (file: string) => void }
  ) => Promise<Compiler>;
};
const { Scanner } = fromPlugin("@tailwindcss/oxide") as {
  Scanner: new (options: { sources: Source[] }) => {
    files: string[];
    scan: () => string[];
  };
};

const ignoreDependency = (): void => {
  // The scan below only needs the sources, not the imported files
};

const scannedFiles = async (): Promise<string[]> => {
  const css = readFileSync(path.join(appDir, "globals.css"), "utf-8");
  const compiler = await compile(css, {
    base: appDir,
    onDependency: ignoreDependency,
  });
  // As @tailwindcss/postcss does: with no source(...) on the import, the
  // project root is scanned, minus the @source not patterns
  const start: Source[] =
    compiler.root === null
      ? [{ base: root, negated: false, pattern: "**/*" }]
      : [];
  const scanner = new Scanner({ sources: [...start, ...compiler.sources] });
  scanner.scan();
  return scanner.files.map((file) => path.relative(root, file));
};

describe("Tailwind's sources", () => {
  it("scan the app's code but not plans/ or docs/", async () => {
    const files = await scannedFiles();
    expect(files).toContain(path.join("components", "ui", "button.tsx"));
    expect(files).toContain(path.join("app", "layout.tsx"));
    expect(
      files.filter(
        (file) =>
          file.startsWith(`plans${path.sep}`) ||
          file.startsWith(`docs${path.sep}`)
      )
    ).toEqual([]);
  });
});
