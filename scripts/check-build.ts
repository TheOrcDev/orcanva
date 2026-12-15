// Numeric gates on the real production build (plan 05, be empirical).
//
//   pnpm build && pnpm build:check   prints the scorecard; exits 1 when a
//                                    gate fails
//
// Budgets and exceptions live in scripts/build-gates.json, with the value
// each was measured at. Raise one only in a reviewed PR that says why.
// Plain Node runs this (node scripts/check-build.ts), so it imports by
// relative path with the .ts extension.
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

import {
  pathOf,
  readPage,
  readSitemap,
  runGates,
  scorecard,
  siteDefaults,
} from "../lib/quality/build-gates.ts";
import type { GateConfig, PageFacts } from "../lib/quality/build-gates.ts";

const ROOT = path.join(import.meta.dirname, "..");
const NEXT = path.resolve(ROOT, process.argv[2] ?? ".next");
const APP = path.join(NEXT, "server", "app");
const CHUNKS = path.join(NEXT, "static", "chunks");
const CONFIG = path.join(import.meta.dirname, "build-gates.json");

const log = (message: string) => {
  process.stdout.write(`${message}\n`);
};

// "/" is index.html; "/magic-eraser" is magic-eraser.html
const htmlFileOf = (pagePath: string): string =>
  path.join(APP, pagePath === "/" ? "index.html" : `${pagePath}.html`);

// A prerendered route the build made that serves an image: its body, and
// headers in .meta saying image/* (an HTML page has neither)
const isImageRoute = (route: string): boolean => {
  const meta = path.join(APP, `${route}.meta`);
  if (!existsSync(path.join(APP, `${route}.body`)) || !existsSync(meta)) {
    return false;
  }
  try {
    const { headers } = JSON.parse(readFileSync(meta, "utf-8")) as {
      headers?: Record<string, string>;
    };
    return headers?.["content-type"]?.startsWith("image/") ?? false;
  } catch {
    return false;
  }
};

const chunkSizes = (): Map<string, number> => {
  const sizes = new Map<string, number>();
  if (!existsSync(CHUNKS)) {
    return sizes;
  }
  for (const name of readdirSync(CHUNKS, { recursive: true }).map(String)) {
    if (name.endsWith(".js")) {
      const bytes = readFileSync(path.join(CHUNKS, name));
      sizes.set(name.split(path.sep).join("/"), gzipSync(bytes).length);
    }
  }
  return sizes;
};

const main = () => {
  if (!existsSync(path.join(NEXT, "BUILD_ID"))) {
    log(`No production build at ${NEXT}: run pnpm build first.`);
    process.exit(1);
  }
  const config = JSON.parse(readFileSync(CONFIG, "utf-8")) as GateConfig;
  const sitemapFile = path.join(APP, "sitemap.xml.body");
  const sitemapUrls = existsSync(sitemapFile)
    ? readSitemap(readFileSync(sitemapFile, "utf-8"))
    : [];
  const pages = new Map<string, PageFacts>();
  for (const url of sitemapUrls) {
    const file = htmlFileOf(pathOf(url));
    if (existsSync(file)) {
      pages.set(pathOf(url), readPage(readFileSync(file, "utf-8")));
    }
  }
  const notFound = path.join(APP, "_not-found.html");
  const defaults = siteDefaults(
    readPage(existsSync(notFound) ? readFileSync(notFound, "utf-8") : "")
  );
  const gates = runGates(
    {
      chunkGzipBytes: chunkSizes(),
      defaults,
      isImageRoute,
      pages,
      sitemapUrls,
    },
    config
  );
  const table = scorecard(gates);
  log(table);
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `## Build gates\n\n${table}\n`
    );
  }
  if (gates.some((gate) => gate.failing.length > 0)) {
    process.exit(1);
  }
};

main();
