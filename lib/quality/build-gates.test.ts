import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import {
  readPage,
  readSitemap,
  runGates,
  scorecard,
  siteDefaults,
} from "@/lib/quality/build-gates";
import type {
  BuildFacts,
  GateConfig,
  PageFacts,
} from "@/lib/quality/build-gates";

const SITE = "https://www.orcanva.app";
const KB = 1024;

const config: GateConfig = {
  baseline: "test",
  budgets: {
    clientJsGzipBytes: { limit: 100 * KB, measured: 90 * KB },
    landingFirstLoadGzipBytes: { limit: 80 * KB, measured: 70 * KB },
    largestChunkGzipBytes: { limit: 50 * KB, measured: 45 * KB },
    pageFirstLoadGzipBytes: { limit: 80 * KB, measured: 70 * KB },
  },
  jsonLdNotRequired: ["/sponsors"],
  origin: SITE,
  rule: "test",
};

const page = (name: string, overrides: Partial<PageFacts> = {}): PageFacts => ({
  canonical: `${SITE}/${name}`,
  description: `About ${name}`,
  firstImages: [],
  jsonLdBlocks: 1,
  jsonLdInvalid: 0,
  ogImage: `${SITE}/${name}/opengraph-image-abc?123`,
  scripts: ["a.js", "b.js"],
  svgBlurs: 0,
  title: `Title of ${name}`,
  ...overrides,
});

const DARK = "(prefers-color-scheme: dark)";
const LIGHT = "(prefers-color-scheme: light)";

const landing = (overrides: Partial<PageFacts> = {}): PageFacts =>
  page("", {
    canonical: SITE,
    firstImages: [LIGHT, DARK],
    ogImage: `${SITE}/opengraph-image-x`,
    ...overrides,
  });

const facts = (
  overrides: {
    pages?: Record<string, PageFacts | undefined>;
    chunks?: Record<string, number>;
    sitemap?: string[];
  } = {}
): BuildFacts => {
  const pages: Record<string, PageFacts | undefined> = {
    "/": landing(),
    "/magic-eraser": page("magic-eraser"),
    "/sponsors": page("sponsors", { jsonLdBlocks: 0 }),
    ...overrides.pages,
  };
  return {
    chunkGzipBytes: new Map(
      Object.entries(
        overrides.chunks ?? {
          "a.js": 40 * KB,
          "b.js": 30 * KB,
          "c.js": 20 * KB,
        }
      )
    ),
    defaults: { description: "A free design editor", title: "Orcanva" },
    isImageRoute: (route) =>
      [
        "/opengraph-image-x",
        "/magic-eraser/opengraph-image-abc",
        "/sponsors/opengraph-image-abc",
      ].includes(route),
    pages: new Map(
      Object.entries(pages).flatMap(([key, value]) =>
        value ? [[key, value] as const] : []
      )
    ),
    sitemapUrls: overrides.sitemap ?? [
      `${SITE}/`,
      `${SITE}/magic-eraser`,
      `${SITE}/sponsors`,
    ],
  };
};

const failures = (build: BuildFacts) =>
  runGates(build, config).flatMap((gate) => gate.failing);

describe("readPage", () => {
  it("reads metadata in any attribute order, entities decoded", () => {
    const read = readPage(`<html><head>
      <title>Remove AI metadata &amp; more</title>
      <meta content="Strip C2PA &#x27;tags&#x27;" name="description"/>
      <link href="https://www.orcanva.app/x" rel="canonical"/>
      <meta property="og:image" content="https://www.orcanva.app/x/opengraph-image-1?h"/>
      <meta property="og:image" content="https://www.orcanva.app/second"/>
      <script type="application/ld+json">{"@type":"WebPage"}</script>
      <script type="application/ld+json">{broken</script>
      <script src="/_next/static/chunks/a.js" async=""></script>
      <link rel="preload" as="script" href="/_next/static/chunks/b.js?dpl=1"/>
      <script src="/_next/static/chunks/a.js"></script>
      <link rel="preload" as="image" fetchPriority="high" imageSrcSet="/a.webp 1x" media="(prefers-color-scheme: dark)"/>
      <link rel="preload" as="image" fetchpriority="high" imagesrcset="/c.webp 1x" media="(prefers-color-scheme: light)"/>
      <link rel="preload" as="image" fetchPriority="auto" imageSrcSet="/b.webp 1x"/>
      </head><body>
      <img style="background-image:url(&quot;data:image/svg+xml;charset=utf-8,%3Csvg%3E%3Cfilter%3E%3CfeGaussianBlur stdDeviation=&#x27;20&#x27;/%3E&quot;)"/>
      <img style="background-image:url(&quot;data:image/svg+xml;charset=utf-8,%3Csvg/%3E&quot;)"/>
      <svg><filter><feGaussianBlur stdDeviation="2"></feGaussianBlur></filter></svg>
    </body></html>`);
    expect(read).toEqual({
      canonical: "https://www.orcanva.app/x",
      description: "Strip C2PA 'tags'",
      firstImages: [DARK, LIGHT],
      jsonLdBlocks: 2,
      jsonLdInvalid: 1,
      ogImage: "https://www.orcanva.app/x/opengraph-image-1?h",
      scripts: ["a.js", "b.js"],
      svgBlurs: 1,
      title: "Remove AI metadata & more",
    });
  });

  it("finds nothing on a page without metadata", () => {
    expect(readPage("<html><body>Hi</body></html>")).toEqual({
      canonical: "",
      description: "",
      firstImages: [],
      jsonLdBlocks: 0,
      jsonLdInvalid: 0,
      ogImage: "",
      scripts: [],
      svgBlurs: 0,
      title: "",
    });
  });
});

describe("readSitemap", () => {
  it("lists every URL", () => {
    expect(
      readSitemap(
        "<urlset><url><loc>https://a.b/</loc></url><url><loc>https://a.b/c</loc></url></urlset>"
      )
    ).toEqual(["https://a.b/", "https://a.b/c"]);
  });
});

describe("runGates", () => {
  it("passes a build that keeps every rule", () => {
    expect(failures(facts())).toEqual([]);
    expect(scorecard(runGates(facts(), config))).not.toContain("FAIL");
  });

  it("fails a sitemap page the build didn't prerender, or with another canonical", () => {
    expect(failures(facts({ pages: { "/magic-eraser": undefined } }))).toEqual([
      "/magic-eraser: no prerendered page",
    ]);
    expect(
      failures(
        facts({
          pages: {
            "/magic-eraser": page("magic-eraser", {
              canonical: `${SITE}/other`,
            }),
          },
        })
      )
    ).toEqual([
      `/magic-eraser: canonical is "${SITE}/other", not ${SITE}/magic-eraser`,
    ]);
  });

  it("fails an empty sitemap", () => {
    expect(failures(facts({ sitemap: [] }))).toContain(
      "the sitemap lists no pages"
    );
  });

  it("fails a missing title, description or og:image, and one the build didn't make", () => {
    expect(
      failures(
        facts({
          pages: {
            "/magic-eraser": page("magic-eraser", {
              description: "",
              ogImage: "",
              title: "",
            }),
          },
        })
      )
    ).toEqual([
      "/magic-eraser: no title of its own",
      "/magic-eraser: no description of its own",
      "/magic-eraser: no og:image",
    ]);
    expect(
      failures(
        facts({
          pages: {
            "/magic-eraser": page("magic-eraser", {
              ogImage: `${SITE}/gone.png`,
            }),
          },
        })
      )
    ).toEqual([
      `/magic-eraser: og:image ${SITE}/gone.png is not an image the build made`,
    ]);
  });

  // PR #17 review: the origin was dropped and any route counted, so a page
  // or a localhost URL passed as the share image
  it("fails an og:image off the production origin, or that is a page, not an image", () => {
    expect(
      failures(
        facts({
          pages: {
            "/magic-eraser": page("magic-eraser", {
              ogImage: "http://localhost:3000/magic-eraser/opengraph-image-abc",
            }),
          },
        })
      )
    ).toEqual([
      "/magic-eraser: og:image http://localhost:3000/magic-eraser/opengraph-image-abc is not on https://www.orcanva.app",
    ]);
    expect(
      failures(
        facts({
          pages: {
            "/magic-eraser": page("magic-eraser", {
              ogImage: `${SITE}/magic-eraser`,
            }),
          },
        })
      )
    ).toEqual([
      `/magic-eraser: og:image ${SITE}/magic-eraser is not an image the build made`,
    ]);
  });

  it("fails a sitemap URL off the production origin", () => {
    expect(
      failures(
        facts({ sitemap: [`${SITE}/`, "http://localhost:3000/magic-eraser"] })
      )
    ).toEqual([
      "http://localhost:3000/magic-eraser: not on https://www.orcanva.app",
    ]);
  });

  // PR #17 review: with no not-found page the defaults were empty, and
  // "of its own" checked nothing
  it("fails when the site's defaults can't be read", () => {
    const build = facts();
    expect(
      failures({ ...build, defaults: { description: "", title: "" } })
    ).toEqual([
      "the site's default title and description couldn't be read (is _not-found.html in the build?)",
    ]);
  });

  // PR #17 review: a page whose chunks the checker can't see counted as
  // 0 bytes and passed
  it("fails a page whose up-front JS can't be measured", () => {
    expect(
      failures(
        facts({
          pages: { "/magic-eraser": page("magic-eraser", { scripts: [] }) },
        })
      )
    ).toEqual(["/magic-eraser: loads no client chunk the checker can see"]);
    expect(
      failures(
        facts({
          pages: {
            "/magic-eraser": page("magic-eraser", {
              scripts: ["a.js", "gone.js"],
            }),
          },
        })
      )
    ).toEqual(["/magic-eraser: loads gone.js, which isn't in the build"]);
  });

  // A page that sets no description inherits the site's, which passed a
  // plain "has a description" check on the real build
  it("fails a page showing the site's default title or description", () => {
    expect(
      failures(
        facts({
          pages: {
            "/magic-eraser": page("magic-eraser", {
              description: "A free design editor",
              title: "Orcanva",
            }),
          },
        })
      )
    ).toEqual([
      "/magic-eraser: no title of its own",
      "/magic-eraser: no description of its own",
    ]);
  });

  it("reads the site's defaults from the not-found page", () => {
    expect(
      siteDefaults(
        readPage(
          '<title>Page not found · Orcanva</title><meta name="description" content="A free design editor"/>'
        )
      )
    ).toEqual({ description: "A free design editor", title: "Orcanva" });
  });

  it("fails two pages with one title or one description", () => {
    expect(
      failures(
        facts({
          pages: {
            "/magic-eraser": page("magic-eraser", {
              description: "About sponsors",
              title: "Title of sponsors",
            }),
          },
        })
      )
    ).toEqual([
      'title "Title of sponsors" is on more than one page',
      'description "About sponsors" is on more than one page',
    ]);
  });

  it("fails a page without JSON-LD unless it's a listed exception, and any that doesn't parse", () => {
    expect(
      failures(
        facts({
          pages: { "/magic-eraser": page("magic-eraser", { jsonLdBlocks: 0 }) },
        })
      )
    ).toEqual(["/magic-eraser: no JSON-LD"]);
    expect(
      failures(
        facts({
          pages: {
            "/sponsors": page("sponsors", {
              jsonLdBlocks: 1,
              jsonLdInvalid: 1,
            }),
          },
        })
      )
    ).toEqual(["/sponsors: 1 JSON-LD block(s) don't parse"]);
  });

  it("fails each size over its limit, at the limit passing", () => {
    expect(
      failures(
        facts({ chunks: { "a.js": 50 * KB, "b.js": 30 * KB, "c.js": 20 * KB } })
      )
    ).toEqual([]);
    expect(
      failures(
        facts({ chunks: { "a.js": 40 * KB, "b.js": 30 * KB, "c.js": 31 * KB } })
      )
    ).toEqual(["3 chunks: 101.0 KB, over the 100.0 KB limit"]);
    expect(
      failures(facts({ chunks: { "a.js": 51 * KB, "b.js": 20 * KB } }))
    ).toEqual(["a.js: 51.0 KB, over the 50.0 KB limit"]);
    expect(
      failures(facts({ chunks: { "a.js": 45 * KB, "b.js": 36 * KB } }))
    ).toEqual([
      "/: 81.0 KB, over the 80.0 KB limit",
      "/: 81.0 KB, over the 80.0 KB limit",
    ]);
  });

  it("fails a landing over its own limit though under the one for every page", () => {
    const landingFirstLoadGzipBytes = { limit: 69 * KB, measured: 65 * KB };
    const budgets = { ...config.budgets, landingFirstLoadGzipBytes };
    expect(
      runGates(facts(), { ...config, budgets }).flatMap((gate) => gate.failing)
    ).toEqual(["/: 70.0 KB, over the 69.0 KB limit"]);
  });

  it("fails a landing whose hero painting isn't preloaded once per theme", () => {
    for (const firstImages of [[], [LIGHT], [""], [LIGHT, DARK, ""]]) {
      expect(
        failures(facts({ pages: { "/": landing({ firstImages }) } }))
      ).toEqual([
        `/: high-priority image preloads for [${firstImages.toSorted().join(", ")}], not one per theme`,
      ]);
    }
  });

  it("fails a page with an SVG blur placeholder", () => {
    expect(
      failures(
        facts({
          pages: { "/magic-eraser": page("magic-eraser", { svgBlurs: 2 }) },
        })
      )
    ).toEqual(["/magic-eraser: 2 placeholder(s) with an SVG blur filter"]);
  });

  it("fails a build with no client chunks", () => {
    expect(failures(facts({ chunks: {} }))).toContain(
      "no client chunks found: is this a build?"
    );
  });
});

describe("scripts/build-gates.json", () => {
  const committed = JSON.parse(
    readFileSync(
      path.join(import.meta.dirname, "..", "..", "scripts", "build-gates.json"),
      "utf-8"
    )
  ) as GateConfig;

  // A limit moves only with its measured value: raising one without a new
  // measurement would hide growth the gate is there to show
  it("sets every limit 5% over its measured value, to the next KB", () => {
    for (const [name, budget] of Object.entries(committed.budgets)) {
      expect(budget.measured, name).toBeGreaterThan(0);
      expect(budget.limit, name).toBe(
        Math.ceil((budget.measured * 1.05) / KB) * KB
      );
    }
  });
});
