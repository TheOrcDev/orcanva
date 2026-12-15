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
}

export interface Gate {
  name: string;
  measured: string;
  threshold: string;
  // One line per failing case; empty when the gate passes
  failing: string[];
}

export interface Budget {
  measured: number;
  limit: number;
}

export interface GateConfig {
  // The commit the budgets were measured on, and how they were set
  baseline: string;
  rule: string;
  budgets: {
    clientJsGzipBytes: Budget;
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
  // Whether a prerendered route exists for a path (og:image targets)
  routeExists: (path: string) => boolean;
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
      match.groups?.key ?? "",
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
    jsonLdBlocks: 0,
    jsonLdInvalid: 0,
    ogImage: "",
    scripts: [],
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

/** Every sitemap URL is a prerendered page whose canonical is that URL. */
const sitemapGate = (facts: BuildFacts): Gate => {
  const failing = pagesOf(facts).flatMap(({ page, path, url }) => {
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
    name: "Sitemap pages prerendered, canonical = their URL",
    threshold: "0 failing, at least 1 page",
  };
};

/** Every sitemap page has a title and a description of its own (not the
 * site's defaults, which a page that sets none inherits) and an og:image
 * that the build made, and no two pages share a title or a description. */
const metadataGate = (facts: BuildFacts): Gate => {
  const pages = pagesOf(facts).flatMap(({ page, path }) =>
    page ? [{ page, path }] : []
  );
  const failing: string[] = [];
  for (const { page, path } of pages) {
    if (!page.title || page.title === facts.defaults.title) {
      failing.push(`${path}: no title of its own`);
    }
    if (!page.description || page.description === facts.defaults.description) {
      failing.push(`${path}: no description of its own`);
    }
    if (!page.ogImage) {
      failing.push(`${path}: no og:image`);
    } else if (!facts.routeExists(pathOf(page.ogImage))) {
      failing.push(`${path}: og:image ${page.ogImage} isn't in the build`);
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
    name: "Title, description and og:image on every sitemap page, all unique",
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
  threshold: `≤ ${kb(budget.limit)} (measured ${kb(budget.measured)} at ${baseline})`,
});

const firstLoad = (facts: BuildFacts, page: PageFacts): number => {
  let total = 0;
  for (const chunk of page.scripts) {
    total += facts.chunkGzipBytes.get(chunk) ?? 0;
  }
  return total;
};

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
  return [
    all,
    budgetGate(
      "Largest client chunk, gzipped",
      largest.bytes,
      budgets.largestChunkGzipBytes,
      largest.name,
      baseline
    ),
    budgetGate(
      "Most JS a sitemap page loads up front, gzipped",
      heaviest.bytes,
      budgets.pageFirstLoadGzipBytes,
      heaviest.name,
      baseline
    ),
  ];
};

/** Every gate over one build. */
export const runGates = (facts: BuildFacts, config: GateConfig): Gate[] => {
  const sitemap = sitemapGate(facts);
  if (facts.sitemapUrls.length === 0) {
    sitemap.failing.push("the sitemap lists no pages");
  }
  return [
    sitemap,
    metadataGate(facts),
    jsonLdGate(facts, config),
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
