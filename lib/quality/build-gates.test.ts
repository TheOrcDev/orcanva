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
    largestChunkGzipBytes: { limit: 50 * KB, measured: 45 * KB },
    pageFirstLoadGzipBytes: { limit: 80 * KB, measured: 70 * KB },
  },
  jsonLdNotRequired: ["/sponsors"],
  rule: "test",
};

const page = (name: string, overrides: Partial<PageFacts> = {}): PageFacts => ({
  canonical: `${SITE}/${name}`,
  description: `About ${name}`,
  jsonLdBlocks: 1,
  jsonLdInvalid: 0,
  ogImage: `${SITE}/${name}/opengraph-image-abc?123`,
  scripts: ["a.js", "b.js"],
  title: `Title of ${name}`,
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
    "/": page("", { canonical: SITE, ogImage: `${SITE}/opengraph-image-x` }),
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
    pages: new Map(
      Object.entries(pages).flatMap(([key, value]) =>
        value ? [[key, value] as const] : []
      )
    ),
    routeExists: (route) =>
      [
        "/opengraph-image-x",
        "/magic-eraser/opengraph-image-abc",
        "/sponsors/opengraph-image-abc",
      ].includes(route),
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
    </head></html>`);
    expect(read).toEqual({
      canonical: "https://www.orcanva.app/x",
      description: "Strip C2PA 'tags'",
      jsonLdBlocks: 2,
      jsonLdInvalid: 1,
      ogImage: "https://www.orcanva.app/x/opengraph-image-1?h",
      scripts: ["a.js", "b.js"],
      title: "Remove AI metadata & more",
    });
  });

  it("finds nothing on a page without metadata", () => {
    expect(readPage("<html><body>Hi</body></html>")).toEqual({
      canonical: "",
      description: "",
      jsonLdBlocks: 0,
      jsonLdInvalid: 0,
      ogImage: "",
      scripts: [],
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
    ).toEqual([`/magic-eraser: og:image ${SITE}/gone.png isn't in the build`]);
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
    ).toEqual(["/: 81.0 KB, over the 80.0 KB limit"]);
  });

  it("fails a build with no client chunks", () => {
    expect(failures(facts({ chunks: {} }))).toEqual([
      "no client chunks found: is this a build?",
    ]);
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
