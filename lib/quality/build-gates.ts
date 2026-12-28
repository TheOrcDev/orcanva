// Plan 05 (be empirical): numeric gates on the real production build. The
// evaluators here are pure, so tests can feed them broken and valid
// fixtures; scripts/check-build.ts reads .next and runs them. Plain Node
// runs that script, so this file imports nothing.

export interface PageFacts {
  title: string;
  description: string;
  canonical: string;
  ogImage: string;
  jsonLdBlocks: number;
  jsonLdInvalid: number;
  // Client chunks the page loads up front, as /_next/static/chunks paths
  scripts: string[];
  // The media query of each picture the page asks for early and first
  firstImages: string[];
  // Placeholders drawn with an SVG blur filter (next/image's
  // placeholder="blur"), which are slow to paint at full width
  svgBlurs: number;
}

interface Gate {
  name: string;
  measured: string;
  threshold: string;
  // One line per failing case; empty when the gate passes
  failing: string[];
}

export interface Budget {
  measured: number;
  limit: number;
  // When it wasn't measured on the config's baseline
  baseline?: string;
}

export interface GateConfig {
  // The commit the budgets were measured on (a budget may name its own),
  // and how they were set
  baseline: string;
  // The production origin: sitemap URLs and og:image URLs must be on it
  origin: string;
  rule: string;
  budgets: {
    clientJsGzipBytes: Budget;
    landingFirstLoadGzipBytes: Budget;
    largestChunkGzipBytes: Budget;
    pageFirstLoadGzipBytes: Budget;
  };
  // Sitemap paths that need no JSON-LD, each a reviewed exception
  jsonLdNotRequired: string[];
}

export interface BuildFacts {
  sitemapUrls: string[];
  // By path ("/", "/magic-eraser"); missing when the build has no page
  pages: ReadonlyMap<string, PageFacts>;
  // Whether the build made an image at a path (a prerendered route that
  // serves image/*), for og:image targets; an HTML page isn't one
  isImageRoute: (path: string) => boolean;
  // Gzipped size of every client chunk, by chunk path
  chunkGzipBytes: ReadonlyMap<string, number>;
  // What a page without its own title or description shows: the site's
  // defaults (read from the not-found page, which sets only a title)
  defaults: { title: string; description: string };
}

const TAG = /<(?<name>meta|link|title)\b(?<attributes>[^>]*)>/giu;
const ATTRIBUTE = /(?<key>[\w:-]+)="(?<value>[^"]*)"/gu;
const TITLE = /<title>(?<text>[^<]*)<\/title>/u;
const JSON_LD =
  /<script type="application\/ld\+json"[^>]*>(?<body>[\s\S]*?)<\/script>/gu;
const CHUNK = /(?:src|href)="\/_next\/static\/chunks\/(?<chunk>[^"?]+\.js)/gu;
const SVG_BLUR = /data:image\/svg\+xml[^"]*?feGaussianBlur/gu;
const SITEMAP_URL = /<loc>(?<url>[^<]+)<\/loc>/gu;
const ENTITIES: Record<string, string> = {
  "&#x27;": "'",
  "&amp;": "&",
  "&gt;": ">",
  "&lt;": "<",
  "&quot;": '"',
};
const ENTITY = /&(?:amp|lt|gt|quot|#x27);/gu;

const decode = (text: string): string =>
  text.replaceAll(ENTITY, (entity) => ENTITIES[entity] ?? entity);

const attributesOf = (text: string): Map<string, string> =>
  new Map(
    [...text.matchAll(ATTRIBUTE)].map((match) => [
      // HTML ignores case here, and React writes some in camelCase
      (match.groups?.key ?? "").toLowerCase(),
      decode(match.groups?.value ?? ""),
    ])
  );

const isValidJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** What a prerendered page tells search engines, and the JS it loads. */
export const readPage = (html: string): PageFacts => {
  const facts: PageFacts = {
    canonical: "",
    description: "",
    firstImages: [],
    jsonLdBlocks: 0,
    jsonLdInvalid: 0,
    ogImage: "",
    scripts: [],
    svgBlurs: [...html.matchAll(SVG_BLUR)].length,
    title: decode(html.match(TITLE)?.groups?.text ?? "").trim(),
  };
  for (const match of html.matchAll(TAG)) {
    const attributes = attributesOf(match.groups?.attributes ?? "");
    const content = attributes.get("content") ?? "";
    if (attributes.get("name") === "description") {
      facts.description = content.trim();
    } else if (attributes.get("property") === "og:image") {
      facts.ogImage ||= content;
    } else if (attributes.get("rel") === "canonical") {
      facts.canonical = attributes.get("href") ?? "";
    } else if (
      attributes.get("rel") === "preload" &&
      attributes.get("as") === "image" &&
      attributes.get("fetchpriority") === "high"
    ) {
      facts.firstImages.push(attributes.get("media") ?? "");
    }
  }
  const blocks = [...html.matchAll(JSON_LD)].map(
    (match) => match.groups?.body ?? ""
  );
  facts.jsonLdBlocks = blocks.length;
  facts.jsonLdInvalid = blocks.filter((body) => !isValidJson(body)).length;
  facts.scripts = [
    ...new Set(
      [...html.matchAll(CHUNK)].map((match) => match.groups?.chunk ?? "")
    ),
  ];
  return facts;
};

export const readSitemap = (xml: string): string[] =>
  [...xml.matchAll(SITEMAP_URL)].map((match) => match.groups?.url ?? "");

/** "https://www.orcanva.app/magic-eraser" → "/magic-eraser" */
/** The site's default title and description, from the not-found page: it
 * sets its own title ("Page not found · Orcanva", the site name after the
 * last " · ") and inherits the description. */
export const siteDefaults = (
  notFound: PageFacts
): { title: string; description: string } => ({
  description: notFound.description,
  title: notFound.title.split(" · ").at(-1) ?? "",
});

export const pathOf = (url: string): string => {
  try {
    return new URL(url).pathname;
  } catch {
    return url;
  }
};

/** A canonical URL, the same with or without the root's trailing slash. */
const sameUrl = (a: string, b: string): boolean =>
  a.replace(/\/$/u, "") === b.replace(/\/$/u, "");

const duplicates = (values: readonly string[]): string[] =>
  values.filter((value, index) => values.indexOf(value) !== index);

const pagesOf = (facts: BuildFacts) =>
  facts.sitemapUrls.map((url) => ({
    page: facts.pages.get(pathOf(url)),
    path: pathOf(url),
    url,
  }));

const originOf = (url: string): string => {
  try {
    return new URL(url).origin;
  } catch {
    return "";
  }
};

/** Every sitemap URL is on the production origin and a prerendered page
 * whose canonical is that URL. */
const sitemapGate = (facts: BuildFacts, config: GateConfig): Gate => {
  const failing = pagesOf(facts).flatMap(({ page, path, url }) => {
    if (originOf(url) !== config.origin) {
      return [`${url}: not on ${config.origin}`];
    }
    if (!page) {
      return [`${path}: no prerendered page`];
    }
    return sameUrl(page.canonical, url)
      ? []
      : [`${path}: canonical is "${page.canonical}", not ${url}`];
  });
  return {
    failing,
    measured: `${facts.sitemapUrls.length - failing.length} / ${facts.sitemapUrls.length} pages`,
    name: "Sitemap pages on the production origin, prerendered, canonical = their URL",
    threshold: "0 failing, at least 1 page",
  };
};

/** Why a page's og:image isn't one the build made on the production
 * origin, or null when it is. */
const ogImageProblem = (
  page: PageFacts,
  facts: BuildFacts,
  config: GateConfig
): string | null => {
  if (!page.ogImage) {
    return "no og:image";
  }
  if (originOf(page.ogImage) !== config.origin) {
    return `og:image ${page.ogImage} is not on ${config.origin}`;
  }
  return facts.isImageRoute(pathOf(page.ogImage))
    ? null
    : `og:image ${page.ogImage} is not an image the build made`;
};

/** Every sitemap page has a title and a description of its own (not the
 * site's defaults, which a page that sets none inherits) and an og:image
 * the build made on the production origin; no two pages share a title or
 * a description. Pages may share an og:image (the site's default one). */
const metadataGate = (facts: BuildFacts, config: GateConfig): Gate => {
  const pages = pagesOf(facts).flatMap(({ page, path }) =>
    page ? [{ page, path }] : []
  );
  const failing: string[] = [];
  // Without the defaults, "of its own" would check nothing
  if (!facts.defaults.title || !facts.defaults.description) {
    failing.push(
      "the site's default title and description couldn't be read (is _not-found.html in the build?)"
    );
  }
  for (const { page, path } of pages) {
    if (!page.title || page.title === facts.defaults.title) {
      failing.push(`${path}: no title of its own`);
    }
    if (!page.description || page.description === facts.defaults.description) {
      failing.push(`${path}: no description of its own`);
    }
    const ogImage = ogImageProblem(page, facts, config);
    if (ogImage) {
      failing.push(`${path}: ${ogImage}`);
    }
  }
  for (const title of new Set(
    duplicates(pages.map(({ page }) => page.title))
  )) {
    failing.push(`title "${title}" is on more than one page`);
  }
  for (const description of new Set(
    duplicates(pages.map(({ page }) => page.description))
  )) {
    failing.push(`description "${description}" is on more than one page`);
  }
  return {
    failing,
    measured: `${failing.length} problems on ${pages.length} pages`,
    name: "Own title and description on every sitemap page, each unique; og:image a build-made image on the production origin",
    threshold: "0 failing",
  };
};

/** Every sitemap page has JSON-LD unless listed, and all of it parses. */
const jsonLdGate = (facts: BuildFacts, config: GateConfig): Gate => {
  const exempt = new Set(config.jsonLdNotRequired);
  const failing: string[] = [];
  let withJsonLd = 0;
  for (const { page, path } of pagesOf(facts)) {
    if (page) {
      if (page.jsonLdBlocks > 0) {
        withJsonLd += 1;
      } else if (!exempt.has(path)) {
        failing.push(`${path}: no JSON-LD`);
      }
      if (page.jsonLdInvalid > 0) {
        failing.push(
          `${path}: ${page.jsonLdInvalid} JSON-LD block(s) don't parse`
        );
      }
    }
  }
  return {
    failing,
    measured: `${withJsonLd} / ${facts.sitemapUrls.length} pages with JSON-LD`,
    name: "JSON-LD on every sitemap page (reviewed exceptions listed), all parsing",
    threshold: `0 failing; exceptions: ${config.jsonLdNotRequired.join(", ") || "none"}`,
  };
};

// The landing's hero has a painting per theme, each asked for from the HTML
// only by visitors on that theme
const HERO_SCHEMES = [
  "(prefers-color-scheme: dark)",
  "(prefers-color-scheme: light)",
];

/** The landing asks for its hero painting early, one theme's only, and no
 * page draws a placeholder with an SVG blur filter: a late painting and
 * that filter were what made the landing slow to appear. */
const firstPaintGate = (facts: BuildFacts): Gate => {
  const failing = pagesOf(facts).flatMap(({ page, path }) =>
    page && page.svgBlurs > 0
      ? [`${path}: ${page.svgBlurs} placeholder(s) with an SVG blur filter`]
      : []
  );
  const landing = facts.pages.get("/");
  const media = (landing?.firstImages ?? []).toSorted();
  if (media.join(",") !== HERO_SCHEMES.join(",")) {
    failing.push(
      `/: high-priority image preloads for [${media.join(", ")}], not one per theme`
    );
  }
  return {
    failing,
    measured: `${media.length} hero preloads, ${failing.length} problems`,
    name: "Landing preloads its hero painting per theme; no SVG blur placeholders",
    threshold: "0 failing",
  };
};

const kb = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KB`;

const budgetGate = (
  name: string,
  value: number,
  budget: Budget,
  worst: string,
  baseline: string
): Gate => ({
  failing:
    value > budget.limit
      ? [`${worst}: ${kb(value)}, over the ${kb(budget.limit)} limit`]
      : [],
  measured: `${kb(value)}${worst ? ` (${worst})` : ""}`,
  name,
  threshold: `≤ ${kb(budget.limit)} (measured ${kb(budget.measured)} at ${budget.baseline ?? baseline})`,
});

const firstLoad = (facts: BuildFacts, page: PageFacts): number => {
  let total = 0;
  for (const chunk of page.scripts) {
    total += facts.chunkGzipBytes.get(chunk) ?? 0;
  }
  return total;
};

/** Pages whose up-front JS can't be measured: they load no chunk the
 * checker can see (say, an asset prefix it doesn't read), or a chunk the
 * build doesn't have. Either would count as 0 bytes and pass. */
const unmeasuredPages = (facts: BuildFacts): string[] =>
  pagesOf(facts).flatMap(({ page, path }) => {
    if (!page) {
      return [];
    }
    if (page.scripts.length === 0) {
      return [`${path}: loads no client chunk the checker can see`];
    }
    return page.scripts
      .filter((chunk) => !facts.chunkGzipBytes.has(chunk))
      .map((chunk) => `${path}: loads ${chunk}, which isn't in the build`);
  });

/** Client JS, gzipped: all of it, the largest chunk, and the most any
 * sitemap page loads up front. */
const jsGates = (facts: BuildFacts, config: GateConfig): Gate[] => {
  let total = 0;
  let largest = { bytes: 0, name: "" };
  for (const [name, bytes] of facts.chunkGzipBytes) {
    total += bytes;
    if (bytes > largest.bytes) {
      largest = { bytes, name };
    }
  }
  let heaviest = { bytes: 0, name: "" };
  for (const { page, path } of pagesOf(facts)) {
    const bytes = page ? firstLoad(facts, page) : 0;
    if (bytes > heaviest.bytes) {
      heaviest = { bytes, name: path };
    }
  }
  const { baseline, budgets } = config;
  const all = budgetGate(
    "Client JS, gzipped, all chunks",
    total,
    budgets.clientJsGzipBytes,
    `${facts.chunkGzipBytes.size} chunks`,
    baseline
  );
  if (facts.chunkGzipBytes.size === 0) {
    all.failing.push("no client chunks found: is this a build?");
  }
  const gates = [
    all,
    budgetGate(
      "Largest client chunk, gzipped",
      largest.bytes,
      budgets.largestChunkGzipBytes,
      largest.name,
      baseline
    ),
  ];
  const landing = facts.pages.get("/");
  gates.push(
    budgetGate(
      "JS the landing page loads up front, gzipped",
      landing ? firstLoad(facts, landing) : 0,
      budgets.landingFirstLoadGzipBytes,
      "/",
      baseline
    )
  );
  const perPage = budgetGate(
    "Most JS a sitemap page loads up front, gzipped",
    heaviest.bytes,
    budgets.pageFirstLoadGzipBytes,
    heaviest.name,
    baseline
  );
  perPage.failing.push(...unmeasuredPages(facts));
  return [...gates, perPage];
};

/** Every gate over one build. */
export const runGates = (facts: BuildFacts, config: GateConfig): Gate[] => {
  const sitemap = sitemapGate(facts, config);
  if (facts.sitemapUrls.length === 0) {
    sitemap.failing.push("the sitemap lists no pages");
  }
  return [
    sitemap,
    metadataGate(facts, config),
    jsonLdGate(facts, config),
    firstPaintGate(facts),
    ...jsGates(facts, config),
  ];
};

/** The gates as a Markdown table, then each failing case. */
export const scorecard = (gates: readonly Gate[]): string => {
  const rows = gates.map(
    (gate) =>
      `| ${gate.name} | ${gate.measured} | ${gate.threshold} | ${gate.failing.length === 0 ? "pass" : `FAIL (${gate.failing.length})`} |`
  );
  const failures = gates.flatMap((gate) =>
    gate.failing.map((line) => `- ${gate.name}: ${line}`)
  );
  return [
    "| Gate | Measured | Threshold | Result |",
    "| --- | --- | --- | --- |",
    ...rows,
    ...(failures.length > 0 ? ["", "Failing:", ...failures] : []),
  ].join("\n");
};
