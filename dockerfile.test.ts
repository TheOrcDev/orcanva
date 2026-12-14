// Regression test for c557053 (fix(docker)): the runner is plain Alpine
// with node's binary copied in from the node image, so both must be built
// on the same Alpine release or node can't find the libraries it was built
// against. node:24-alpine floated to whatever release Docker Hub tagged,
// while the runner pinned alpine:3.24. The fix also added a healthcheck that
// asks for robots.txt, which is prerendered and so never needs the database.
import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

const DOCKERFILE = readFileSync(
  new URL("Dockerfile", import.meta.url),
  "utf-8"
);

const CONTINUATION = /\\\n\s*/gu;
const ARG_LINE = /^ARG (?<name>\w+)=(?<value>\S+)$/u;
const FROM_LINE = /^FROM (?<image>\S+)(?: AS (?<stage>\S+))?$/iu;
const VARIABLE = /\$\{(?<name>\w+)\}/gu;
const COPY_FROM = /^COPY --from=(?<stage>\S+) /u;
// node:<version>-alpine<release> or alpine:<release>
const ALPINE_RELEASE = /^(?:node:[^-]+-alpine|alpine:)(?<release>[\d.]*)$/u;

interface Stage {
  name: string;
  /** The image after ARG defaults are filled in */
  image: string;
  lines: string[];
}

const stages = (): Stage[] => {
  const args = new Map<string, string>();
  const found: Stage[] = [];
  const lines = DOCKERFILE.replaceAll(CONTINUATION, " ").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    const arg = ARG_LINE.exec(line)?.groups;
    if (arg && found.length === 0) {
      args.set(arg.name, arg.value);
    }
    const from = FROM_LINE.exec(line)?.groups;
    if (from) {
      const image = from.image.replaceAll(
        VARIABLE,
        (_match, name: string) => args.get(name) ?? ""
      );
      found.push({ image, lines: [], name: from.stage ?? image });
    } else {
      found.at(-1)?.lines.push(line);
    }
  }
  return found;
};

/** The image a stage really starts from, following FROM <other stage>. */
const baseImage = (all: Stage[], stage: Stage): string => {
  const parent = all.find((candidate) => candidate.name === stage.image);
  return parent ? baseImage(all, parent) : stage.image;
};

const alpineRelease = (image: string): string | undefined =>
  ALPINE_RELEASE.exec(image)?.groups?.release;

describe("Dockerfile", () => {
  it("builds the runner and the stages it copies from on one pinned Alpine release", () => {
    const all = stages();
    const runner = all.at(-1);
    expect(runner).toBeDefined();
    const sources = new Set(
      (runner?.lines ?? [])
        .map((line) => COPY_FROM.exec(line)?.groups?.stage)
        .filter((name): name is string => Boolean(name))
    );
    const images = [runner, ...all.filter((stage) => sources.has(stage.name))]
      .filter((stage): stage is Stage => Boolean(stage))
      .map((stage) => baseImage(all, stage));
    expect(images.length).toBeGreaterThan(1);
    const releases = images.map(alpineRelease);
    for (const [at, release] of releases.entries()) {
      // An empty release is a floating tag such as node:24-alpine
      expect(release, images[at]).toMatch(/^\d+\.\d+$/u);
    }
    expect(new Set(releases).size, images.join(", ")).toBe(1);
  });

  it("gives the final image a healthcheck that asks for robots.txt", () => {
    const runner = stages().at(-1);
    const healthcheck = runner?.lines.find((line) =>
      line.startsWith("HEALTHCHECK")
    );
    expect(healthcheck).toBeDefined();
    expect(healthcheck).toContain("/robots.txt");
  });
});
