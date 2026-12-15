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
// ${NAME} or $NAME
const VARIABLE = /\$(?:\{(?<braced>\w+)\}|(?<bare>\w+))/gu;
// --from= may sit anywhere among COPY's flags
const COPY_FROM = /^COPY (?:--\S+ )*--from=(?<stage>\S+)/u;
// node:<version>-alpine<release> or alpine:<release>, optionally @sha256:...
const ALPINE_RELEASE =
  /^(?:node:[^-]+-alpine|alpine:)(?<release>[\d.]*)(?:@sha256:[0-9a-f]+)?$/u;
const PINNED_RELEASE = /^\d+\.\d+$/u;

interface Stage {
  name: string;
  /** The image after ARG defaults are filled in */
  image: string;
  lines: string[];
}

const stages = (text: string): Stage[] => {
  const args = new Map<string, string>();
  const found: Stage[] = [];
  const lines = text.replaceAll(CONTINUATION, " ").split("\n");
  for (const raw of lines) {
    const line = raw.trim();
    const arg = ARG_LINE.exec(line)?.groups;
    if (arg && found.length === 0) {
      args.set(arg.name, arg.value);
    }
    const from = FROM_LINE.exec(line)?.groups;
    if (from) {
      const image = from.image.replaceAll(VARIABLE, (...match: unknown[]) => {
        const groups = match.at(-1) as { braced?: string; bare?: string };
        return args.get(groups.braced ?? groups.bare ?? "") ?? "";
      });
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

/** The base images of the final stage and of every stage it copies from. */
const runnerImages = (text: string): string[] => {
  const all = stages(text);
  const runner = all.at(-1);
  if (!runner) {
    return [];
  }
  const sources = new Set(
    runner.lines
      .map((line) => COPY_FROM.exec(line)?.groups?.stage)
      .filter((name): name is string => Boolean(name))
  );
  return [runner, ...all.filter((stage) => sources.has(stage.name))].map(
    (stage) => baseImage(all, stage)
  );
};

const alpineRelease = (image: string): string | undefined =>
  ALPINE_RELEASE.exec(image)?.groups?.release;

/** One pinned Alpine release across the runner and what it copies from. */
const sharedRelease = (text: string): string | undefined => {
  const images = runnerImages(text);
  const releases = new Set(images.map(alpineRelease));
  const [release] = releases;
  const pinned =
    images.length > 1 &&
    releases.size === 1 &&
    release !== undefined &&
    PINNED_RELEASE.test(release);
  return pinned ? release : undefined;
};

const runnerHealthcheck = (text: string): string | undefined =>
  stages(text)
    .at(-1)
    ?.lines.find((line) => line.startsWith("HEALTHCHECK"));

const dockerfile = (...lines: string[]) => lines.join("\n");

describe("Dockerfile", () => {
  it("builds the runner and the stages it copies from on one pinned Alpine release", () => {
    expect(runnerImages(DOCKERFILE).length, DOCKERFILE).toBeGreaterThan(1);
    expect(
      sharedRelease(DOCKERFILE),
      runnerImages(DOCKERFILE).join(", ")
    ).toMatch(PINNED_RELEASE);
  });

  it("gives the final image a healthcheck that asks for robots.txt", () => {
    const healthcheck = runnerHealthcheck(DOCKERFILE);
    expect(healthcheck).toBeDefined();
    expect(healthcheck).toContain("/robots.txt");
  });
});

describe("Dockerfile release check", () => {
  it("rejects a floating node tag beside a pinned runner", () => {
    const text = dockerfile(
      "FROM node:24-alpine AS node",
      "FROM alpine:3.24 AS runner",
      "COPY --from=node /usr/local/bin/node /usr/local/bin/node"
    );
    expect(sharedRelease(text)).toBeUndefined();
  });

  it("rejects two different pinned releases", () => {
    const text = dockerfile(
      "FROM node:24-alpine3.23 AS node",
      "FROM alpine:3.24 AS runner",
      "COPY --from=node /usr/local/bin/node /usr/local/bin/node"
    );
    expect(sharedRelease(text)).toBeUndefined();
  });

  it("finds --from= after other COPY flags", () => {
    const text = dockerfile(
      "FROM node:24-alpine AS node",
      "FROM alpine:3.24 AS runner",
      "COPY --chown=node:node --from=node /usr/local/bin/node /usr/local/bin/node"
    );
    expect(runnerImages(text)).toEqual(["alpine:3.24", "node:24-alpine"]);
    expect(sharedRelease(text)).toBeUndefined();
  });

  it("reads a release pinned with a digest", () => {
    const text = dockerfile(
      "FROM node:24-alpine3.24@sha256:0123abcd AS node",
      "FROM alpine:3.24@sha256:4567ef01 AS runner",
      "COPY --from=node /usr/local/bin/node /usr/local/bin/node"
    );
    expect(sharedRelease(text)).toBe("3.24");
  });

  it("fills in a bare $VAR as well as a braced one", () => {
    const text = dockerfile(
      "ARG NODE_MAJOR=24",
      "ARG ALPINE_VERSION=3.24",
      "FROM node:$NODE_MAJOR-alpine$ALPINE_VERSION AS node",
      `FROM alpine:\${ALPINE_VERSION} AS runner`,
      "COPY --from=node /usr/local/bin/node /usr/local/bin/node"
    );
    expect(runnerImages(text)).toEqual(["alpine:3.24", "node:24-alpine3.24"]);
    expect(sharedRelease(text)).toBe("3.24");
  });
});
